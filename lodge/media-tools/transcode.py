#!/usr/bin/env python3
"""Download films/episodes from the Plex API, then transcode them into Pi-Zero-friendly MP4s.

Pipeline per item:  download (resumable, size-verified)  ->  transcode  ->  verify duration  ->  delete source.
Downloads and encodes run in parallel with separate concurrency limits and a disk budget.

Target: 720p (never upscaled) H.264 High, 8-bit yuv420p, source frame rate, capped at 4.5 Mbit/s,
AAC-LC stereo 160k with loudness normalisation, moov atom at the front (faststart).

Two encoders:
  default  libx264 preset fast, CRF 21        (best quality per bit; CPU bound)
  --vt     h264_videotoolbox, average bitrate  (Apple hardware encoder; several times faster)

usage: transcode.py jobs.json out_dir src_dir [dl_workers] [enc_workers] [--vt] [--budget-gb N]
                    [--reverse] [--tag NAME] [--preset NAME] [--avoid OTHER_SRC_DIR]

A second pool can work the same job list from the other end: give it --reverse, its own src_dir, a --tag
(so its partial files and logs have their own names) and --avoid pointing at the first pool's src_dir
(so it leaves alone anything the first pool already has in flight).
"""
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request

PLEX = os.environ.get("PLEX_URL", "http://localhost:32400")  # your Plex server

args = sys.argv[1:]
USE_VT = "--vt" in args
if USE_VT:
    args.remove("--vt")
budget_gb = 45
if "--budget-gb" in args:
    i = args.index("--budget-gb")
    budget_gb = float(args[i + 1])
    del args[i:i + 2]
REVERSE = "--reverse" in args
if REVERSE:
    args.remove("--reverse")


def take(flag, default):
    if flag in args:
        i = args.index(flag)
        val = args[i + 1]
        del args[i:i + 2]
        return val
    return default


SW_DECODE = "--sw-decode" in args   # decode on the CPU (leaves the hardware codec to the other pool); HDR still uses it
if SW_DECODE:
    args.remove("--sw-decode")
TAG = take("--tag", "")
PRESET = take("--preset", "fast")
AVOID = take("--avoid", "")
STREAM_OVER = float(take("--stream-over", "0")) * 1e9   # sources bigger than this are read straight from Plex
jobs_path, out_root, src_root = args[0], args[1], args[2]
dl_workers = int(args[3]) if len(args) > 3 else 4
enc_workers = int(args[4]) if len(args) > 4 else 3

jobs = json.load(open(jobs_path))
if REVERSE:
    jobs.reverse()
log_dir = os.path.join(out_root, "_logs")
for d in (out_root, src_root, log_dir):
    os.makedirs(d, exist_ok=True)

dl_sem = threading.Semaphore(dl_workers)
enc_sem = threading.Semaphore(enc_workers)
print_lock = threading.Lock()
T0 = time.time()

# Disk budget: bytes of source files allowed on local disk at once.
budget_cv = threading.Condition()
in_flight = 0
BUDGET = budget_gb * 1e9
MARGIN = 10e9


def say(msg):
    with print_lock:
        print("[%5.1f min] %s" % ((time.time() - T0) / 60, msg), flush=True)


def reserve(size):
    global in_flight
    with budget_cv:
        while True:
            free = shutil.disk_usage(src_root).free
            fits_budget = in_flight == 0 or in_flight + size <= BUDGET
            if fits_budget and free > size + MARGIN:
                in_flight += size
                return
            budget_cv.wait(timeout=20)


def release(size):
    global in_flight
    with budget_cv:
        in_flight -= size
        budget_cv.notify_all()


CLAIMS = os.path.join(os.path.dirname(os.path.abspath(out_root)), "claims")
os.makedirs(CLAIMS, exist_ok=True)


def claim(jid):
    """One pool at a time per item. A claim left by a process that no longer exists is taken over."""
    path = os.path.join(CLAIMS, jid)
    for _ in range(2):
        try:
            fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, str(os.getpid()).encode())
            os.close(fd)
            return True
        except FileExistsError:
            try:
                pid = int(open(path).read().strip() or 0)
            except (OSError, ValueError):
                pid = 0
            if pid == os.getpid():
                return True
            alive = False
            if pid > 0:
                try:
                    os.kill(pid, 0)
                    alive = True
                except OSError:
                    alive = False
            if alive:
                return False
            try:
                os.remove(path)
            except OSError:
                pass
    return False


def unclaim(jid):
    try:
        os.remove(os.path.join(CLAIMS, jid))
    except OSError:
        pass


def plex_meta(key):
    req = urllib.request.Request("%s/library/metadata/%s" % (PLEX, key), headers={"Accept": "application/json"})
    err = None
    for _ in range(10):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)["MediaContainer"]["Metadata"][0]
        except Exception as e:  # noqa: BLE001
            err = e
            time.sleep(2)
    raise RuntimeError("plex metadata %s: %s" % (key, err))


def download(job, expected):
    dest = os.path.join(src_root, job["id"] + os.path.splitext(job["part"])[1])
    url = PLEX + job["part"]
    have = 0
    for attempt in range(1, 200):
        have = os.path.getsize(dest) if os.path.exists(dest) else 0
        if have == expected:
            return dest
        if have > expected:
            os.remove(dest)
        # -C - resumes where the last attempt stopped; Plex sometimes drops the connection or answers 503.
        subprocess.run(["curl", "-sS", "-f", "-C", "-", "--connect-timeout", "15", "--speed-limit", "100000",
                        "--speed-time", "30", "-o", dest, url],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(min(1 + attempt * 0.2, 5))
    raise RuntimeError("download never completed: have %s of %s" % (have, expected))


def source_video(src):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height,sample_aspect_ratio,pix_fmt,field_order,codec_name", "-of", "json", src],
        capture_output=True, text=True).stdout
    return (json.loads(out or "{}").get("streams") or [{}])[0]


def target_size(v):
    """Fit inside 1280x720 with square pixels, never upscale, even dimensions."""
    w, h = int(v.get("width") or 1280), int(v.get("height") or 720)
    sar = v.get("sample_aspect_ratio") or "1:1"
    try:
        a, b = sar.split(":")
        sar_f = float(a) / float(b) if float(a) > 0 and float(b) > 0 else 1.0
    except Exception:  # noqa: BLE001
        sar_f = 1.0
    dw = w * sar_f
    scale = min(1280.0 / dw, 720.0 / h, 1.0)
    tw = max(2, int(round(dw * scale / 2.0)) * 2)
    th = max(2, int(round(h * scale / 2.0)) * 2)
    return tw, th


AUDIO = ["-c:a", "aac_at", "-b:a", "160k",
         "-af", "aformat=channel_layouts=stereo,loudnorm=I=-16:LRA=12:TP=-1.5,aresample=48000"]


def build_cmd(job, src, out_dir, target):
    v = source_video(src)
    tw, th = target_size(v)
    hdr = job.get("hdr", False)
    hw = job.get("hw", True) and (hdr or not SW_DECODE)
    if USE_VT and hdr:
        hw = True
    ten_bit = "10" in (v.get("pix_fmt") or "")
    interlaced = job.get("interlaced") or (v.get("field_order") or "progressive") not in ("progressive", "unknown")
    cmd = ["ffmpeg", "-hide_banner", "-nostdin", "-y", "-loglevel", "warning", "-stats", "-stats_period", "20"]
    if src.startswith("http"):
        cmd += ["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_on_network_error", "1",
                "-reconnect_on_http_error", "4xx,5xx", "-reconnect_delay_max", "30", "-rw_timeout", "60000000"]

    if USE_VT:
        if hw and not interlaced and (hdr or not SW_DECODE):
            cmd += ["-hwaccel", "videotoolbox", "-hwaccel_output_format", "videotoolbox_vld", "-i", src]
            vf = "scale_vt=w=%d:h=%d" % (tw, th)
            if hdr:
                vf += ":color_matrix=bt709:color_primaries=bt709:color_transfer=bt709"
            if hdr or ten_bit:
                vf += ",hwdownload,format=p010le,format=nv12"
        else:
            cmd += ["-i", src]
            vf = ("bwdif=mode=send_frame," if interlaced else "") + \
                "scale=%d:%d:flags=lanczos,setsar=1,format=nv12" % (tw, th)
        venc = ["-c:v", "h264_videotoolbox", "-profile:v", "high", "-level:v", "4.0",
                "-b:v", job.get("vbr", "3000k"), "-maxrate", "4500k", "-bufsize", "9000k", "-g", "96"]
    else:
        if hw:
            cmd += ["-hwaccel", "videotoolbox"]
            if hdr:
                cmd += ["-hwaccel_output_format", "videotoolbox_vld"]
        cmd += ["-i", src]
        if hdr:
            # HDR10 -> SDR BT.709 on the GPU (VideoToolbox does the tone mapping), then download for x264.
            vf = ("scale_vt=w=%d:h=%d:color_matrix=bt709:color_primaries=bt709:color_transfer=bt709,"
                  "hwdownload,format=p010le,format=yuv420p" % (tw, th))
        else:
            vf = ("bwdif=mode=send_frame," if interlaced else "") + \
                "scale=%d:%d:flags=lanczos,setsar=1,format=yuv420p" % (tw, th)
        venc = ["-c:v", "libx264", "-preset", PRESET, "-crf", "21", "-maxrate", "4500k", "-bufsize", "9000k",
                "-profile:v", "high", "-level:v", "4.0", "-g", "96",
                "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"]

    amap = "0:%d" % job["ai"] if job.get("ai") is not None else "0:a:%d" % job.get("a", 0)
    cmd += ["-map", "0:v:0", "-map", amap, "-vf", vf] + venc + AUDIO + [
        "-map_metadata", "-1", "-map_chapters", "-1", "-metadata", "title=" + job["title"],
        "-movflags", "+faststart", "-f", "mp4", target]
    smap = "0:%d" % job["si"] if job.get("si") is not None else (
        "0:s:%d" % job["s"] if job.get("s") is not None else None)
    if smap:
        cmd += ["-map", smap, "-c:s", "webvtt", "-f", "webvtt", os.path.join(out_dir, "en.vtt")]
    return cmd


def probe(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries",
         "format=duration,size,bit_rate:stream=codec_type,codec_name,profile,level,width,height,pix_fmt,avg_frame_rate,channels,sample_rate",
         "-of", "json", path], capture_output=True, text=True).stdout
    return json.loads(out or "{}")


results = {}


def process(job):
    jid = job["id"]
    out_dir = os.path.join(out_root, jid)
    os.makedirs(out_dir, exist_ok=True)
    final = os.path.join(out_dir, "movie.mp4")
    done = os.path.join(out_dir, "done.json")
    if os.path.exists(final) and os.path.exists(done):
        results[jid] = "skip (already done)"
        return
    if AVOID and os.path.isdir(AVOID) and any(f.startswith(jid + ".") for f in os.listdir(AVOID)):
        results[jid] = "skip (the other pool has it)"
        say("%-34s left to the other pool" % jid)
        return
    if not claim(jid):
        results[jid] = "skip (claimed by the other pool)"
        say("%-34s claimed by the other pool" % jid)
        return
    reserved = 0
    try:
        meta = plex_meta(job["key"])
        part = meta["Media"][0]["Part"][0]
        expected_size = int(part["size"])
        expected_dur = float(meta.get("duration", 0)) / 1000.0

        streamed = bool(STREAM_OVER) and expected_size > STREAM_OVER
        if streamed:
            src = PLEX + job["part"]
            say("%-34s %.1f GB source: reading it straight from Plex" % (jid, expected_size / 1e9))
        else:
          with dl_sem:
            reserve(expected_size)
            reserved = expected_size
            t = time.time()
            src = download(job, expected_size)
            dt = max(time.time() - t, 0.01)
            say("%-34s downloaded %.1f GB in %.1f min (%.0f MB/s)" % (
                jid, expected_size / 1e9, dt / 60, expected_size / 1e6 / dt))

        with enc_sem:
            t = time.time()
            if os.path.exists(final) and os.path.exists(done):
                raise RuntimeError("the other pool finished it first")
            suffix = "." + TAG if TAG else ""
            partial = os.path.join(out_dir, "movie.partial%s.mp4" % suffix)
            with open(os.path.join(log_dir, jid + suffix + ".log"), "w") as log:
                cmd = build_cmd(job, src, out_dir, partial)
                log.write(" ".join(cmd) + "\n")
                log.flush()
                rc = subprocess.run(cmd, stdout=log, stderr=subprocess.STDOUT).returncode
            if rc != 0 or not os.path.exists(partial):
                raise RuntimeError("ffmpeg rc=%s" % rc)
            info = probe(partial)
            got = float(info.get("format", {}).get("duration", 0))
            if expected_dur and got < expected_dur * 0.985:
                raise RuntimeError("output too short: %.0fs of expected %.0fs" % (got, expected_dur))
            os.replace(partial, final)
            info["job"] = job
            info["expected_duration"] = expected_dur
            info["encode_seconds"] = round(time.time() - t, 1)
            info["encoder"] = "h264_videotoolbox" if USE_VT else "libx264"
            json.dump(info, open(done, "w"), indent=1)
            say("%-34s DONE  %.0f min, %.2f GB, encoded in %.1f min (%.1fx)" % (
                jid, got / 60, os.path.getsize(final) / 1e9, (time.time() - t) / 60, got / max(time.time() - t, 1)))
        if not streamed:
            os.remove(src)
        results[jid] = "ok"
    except Exception as e:  # noqa: BLE001
        results[jid] = "FAILED: %s" % e
        say("%-34s FAILED: %s" % (jid, e))
    finally:
        unclaim(jid)
        if reserved:
            release(reserved)


say("queue (%s): %d item(s)" % ("videotoolbox" if USE_VT else "x264", len(jobs)))
# A bounded pool of threads walks the queue in order, so priorities in the job file are respected.
queue_lock = threading.Lock()
pending = list(jobs)


def worker():
    while True:
        with queue_lock:
            if not pending:
                return
            job = pending.pop(0)
        process(job)


threads = [threading.Thread(target=worker) for _ in range(dl_workers + enc_workers)]
for th in threads:
    th.start()
    time.sleep(0.3)
for th in threads:
    th.join()
ok = sum(1 for v in results.values() if v == "ok" or v.startswith("skip"))
say("SUMMARY: %d ok, %d failed" % (ok, len(results) - ok))
for j in jobs:
    if not (results.get(j["id"], "?") == "ok" or results.get(j["id"], "").startswith("skip")):
        print("   %-34s %s" % (j["id"], results.get(j["id"], "?")), flush=True)
print("ALL DONE", flush=True)
