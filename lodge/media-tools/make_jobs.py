#!/usr/bin/env python3
"""Build a transcode job list from Plex rating keys, picking English audio/subtitles automatically.

usage: make_jobs.py out.json shelf SPEC [SPEC ...]
  SPEC is  KEY            a movie or a single episode
           KEY:shelf      same, with its own shelf
           show:KEY       every episode of a show (grouped as a show in the Cinema)
"""
import os
import json
import re
import sys
import urllib.request

PLEX = os.environ.get("PLEX_URL", "http://localhost:32400")  # your Plex server
out_path, default_shelf, specs = sys.argv[1], sys.argv[2], sys.argv[3:]
TEXT_SUBS = {"srt", "subrip", "ass", "ssa", "mov_text", "webvtt", "text"}


def get(path):
    req = urllib.request.Request(PLEX + path, headers={"Accept": "application/json"})
    last = None
    for _ in range(6):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)["MediaContainer"]
        except Exception as e:  # noqa: BLE001
            last = e
    raise RuntimeError("%s: %s" % (path, last))


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", (s or "").lower()).strip("-")


def is_eng(s):
    return (s.get("languageCode") or s.get("languageTag") or "").lower() in ("eng", "en", "en-us", "en-gb")


def job_for(m, shelf, show=None):
    part = m["Media"][0]["Part"][0]
    streams = part.get("Stream", [])
    v = next((s for s in streams if s["streamType"] == 1), {})
    audio = [s for s in streams if s["streamType"] == 2 and "index" in s]
    subs = [s for s in streams if s["streamType"] == 3]
    if not audio:
        return None, "no audio stream"
    a = (next((s for s in audio if is_eng(s) and s.get("default")), None)
         or next((s for s in audio if is_eng(s)), None))
    note = ""
    if a is None:
        tagged = [s for s in audio if (s.get("languageCode") or "") not in ("", "und")]
        if tagged and len(tagged) == len(audio):
            return None, "no English audio (%s)" % ",".join(s.get("languageCode", "?") for s in audio)
        a = next((s for s in audio if s.get("default")), None) or audio[0]
        note = " (audio language untagged)"
    eng_text = [s for s in subs if is_eng(s) and (s.get("codec") or "").lower() in TEXT_SUBS and not s.get("forced")]
    emb = next((s for s in eng_text if "index" in s and "key" not in s), None)
    ext = next((s for s in eng_text if "key" in s), None)

    if m.get("type") == "episode":
        show_slug = slug(m.get("grandparentTitle", "show"))[:28]
        jid = "%s-s%se%s" % (show_slug, m.get("parentIndex"), m.get("index"))
        title = "%s: %s" % (m.get("grandparentTitle"), m.get("title"))
        vbr = "2400k"
    else:
        jid = "%s-%s" % (slug(m.get("title"))[:40], m.get("year", ""))
        title = m.get("title")
        vbr = "3200k"
    trc = (v.get("colorTrc") or "").lower()
    job = {
        "id": jid, "key": int(m["ratingKey"]), "title": title, "part": part["key"],
        "hw": (v.get("codec") or "").lower() in ("h264", "hevc"),
        "hdr": trc in ("smpte2084", "arib-std-b67"),
        "ai": a["index"], "si": emb["index"] if emb else None,
        "interlaced": (v.get("scanType") or "").lower() == "interlaced",
        "shelf": shelf, "holiday": shelf in ("family", "specials") or bool(show is None and shelf == "grownups"),
        "kind": m.get("type"), "vbr": vbr, "gb": round(int(part.get("size", 0)) / 1e9, 1),
    }
    if not emb and ext:
        job["ext_sub"] = ext["key"]
    if show:
        job["show"] = show
        job["season"] = m.get("parentIndex")
        job["episode"] = m.get("index")
        job["holiday"] = False
    desc = "%s %sx%s %s%saudio=%s(%s)%s subs=%s %.1fGB" % (
        v.get("codec"), v.get("width"), v.get("height"), "HDR " if job["hdr"] else "",
        "interlaced " if job["interlaced"] else "", a.get("languageCode", "?"), a.get("codec"), note,
        "embedded" if emb else ("external" if ext else "none"), job["gb"])
    return job, desc


jobs = []
for spec in specs:
    if spec.startswith("show:"):
        key = spec.split(":")[1]
        sm = get("/library/metadata/%s" % key)["Metadata"][0]
        show = {"key": int(key), "title": sm.get("title"), "slug": slug(sm.get("title"))[:28]}
        leaves = get("/library/metadata/%s/allLeaves" % key).get("Metadata", [])
        n = 0
        for leaf in leaves:
            if not leaf.get("parentIndex"):  # skip "Specials" season 0
                continue
            m = get("/library/metadata/%s" % leaf["ratingKey"])["Metadata"][0]
            job, desc = job_for(m, "shows", show)
            if job is None:
                print("SKIP %s S%sE%s: %s" % (show["title"], m.get("parentIndex"), m.get("index"), desc))
                continue
            jobs.append(job)
            n += 1
        print("%-36s %d episode(s), %.1f GB" % (show["title"], n, sum(j["gb"] for j in jobs if j.get("show", {}).get("key") == int(key))))
        continue
    key, _, shelf = spec.partition(":")
    m = get("/library/metadata/%s" % key)["Metadata"][0]
    job, desc = job_for(m, shelf or default_shelf)
    if job is None:
        print("SKIP %s: %s" % (m.get("title"), desc))
        continue
    jobs.append(job)
    print("%-36s %-40s %s" % (job["id"], job["title"][:40], desc))

json.dump(jobs, open(out_path, "w"), indent=1)
print("%d job(s), %.0f GB of sources -> %s" % (len(jobs), sum(j["gb"] for j in jobs), out_path))
