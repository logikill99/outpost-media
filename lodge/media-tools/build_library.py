#!/usr/bin/env python3
"""Fetch posters, backdrops, episode stills, subtitles and metadata from Plex and write library.json.

usage: build_library.py out_dir jobs.json [jobs.json ...] [--vault vault.json]

Writes out_dir/<id>/{poster,backdrop,thumb}.jpg, (en.vtt), show art in out_dir/<show-slug>/,
and out_dir/library.json. Only items whose transcode finished (out_dir/<id>/done.json) are listed.
Vault entries are films that already live on the card under media/videos/.
"""
import concurrent.futures
import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone

PLEX = os.environ.get("PLEX_URL", "http://localhost:32400")  # your Plex server
args = sys.argv[1:]
vault = []
if "--vault" in args:
    i = args.index("--vault")
    vault = json.load(open(args[i + 1]))
    del args[i:i + 2]
# --preview FILE: also list items that have not been transcoded yet (runtime from Plex) and write the
# manifest to FILE instead of out_dir/library.json. For testing the site against the full planned library.
PREVIEW = None
if "--preview" in args:
    i = args.index("--preview")
    PREVIEW = args[i + 1]
    del args[i:i + 2]
out_root = args[0]
jobs = []
for p in args[1:]:
    if os.path.exists(p):
        jobs += [j for j in json.load(open(p)) if j["id"] not in {x["id"] for x in jobs}]

SHELVES = [
    {"id": "family", "title": "Christmas favorites"},
    {"id": "specials", "title": "Holiday specials"},
    {"id": "grownups", "title": "After bedtime", "grownups": True},
    {"id": "vault", "title": "More movies"},
]
GROWNUP_RATINGS = {"R", "NC-17", "TV-MA", "TV-14", "PG-13"}


def get(url, binary=False, accept_json=False):
    headers = {"Accept": "application/json"} if accept_json else {}
    last = None
    for _ in range(8):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=30) as r:
                data = r.read()
                return data if binary else data.decode("utf-8", "replace")
        except Exception as e:  # noqa: BLE001
            last = e
    raise RuntimeError("%s: %s" % (url, last))


_meta_cache = {}


def meta(key):
    if key not in _meta_cache:
        _meta_cache[key] = json.loads(get("%s/library/metadata/%s" % (PLEX, key), accept_json=True))["MediaContainer"]["Metadata"][0]
    return _meta_cache[key]


def image(path, w, h, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 2000:
        return True
    if not path:
        return False
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    q = urllib.parse.urlencode({"width": w, "height": h, "minSize": 1, "upscale": 1, "url": path})
    try:
        data = get("%s/photo/:/transcode?%s" % (PLEX, q), binary=True)
    except RuntimeError:
        return False
    tmp = dest + ".src"
    open(tmp, "wb").write(data)
    rc = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-y", "-loglevel", "error", "-i", tmp, "-vf",
                         "scale=%d:%d:force_original_aspect_ratio=increase,crop=%d:%d" % (w, h, w, h),
                         "-frames:v", "1", "-update", "1", "-q:v", "4", dest]).returncode
    os.remove(tmp)
    return rc == 0 and os.path.exists(dest)


def ext_subs(job, d):
    vtt = os.path.join(d, "en.vtt")
    if job.get("ext_sub") and not (os.path.exists(vtt) and os.path.getsize(vtt) > 50):
        srt = os.path.join(d, "en.srt")
        try:
            open(srt, "wb").write(get(PLEX + job["ext_sub"], binary=True))
            for enc in ("UTF-8", "LATIN1"):
                subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-y", "-loglevel", "error", "-sub_charenc", enc,
                                "-i", srt, "-f", "webvtt", vtt])
                if os.path.exists(vtt) and os.path.getsize(vtt) > 50:
                    break
        except RuntimeError:
            pass
        if os.path.exists(srt):
            os.remove(srt)
    ok = os.path.exists(vtt) and os.path.getsize(vtt) > 50
    if os.path.exists(vtt) and not ok:
        os.remove(vtt)
    return ok


def frac(s):
    try:
        a, b = s.split("/")
        return round(float(a) / float(b), 3) if float(b) else None
    except Exception:  # noqa: BLE001
        return None


def sort_title(title):
    for art in ("The ", "A ", "An "):
        if title.startswith(art):
            return title[len(art):]
    return title


def tech(d):
    done_path = os.path.join(d, "done.json")
    if not (os.path.exists(done_path) and os.path.exists(os.path.join(d, "movie.mp4"))):
        return None
    done = json.load(open(done_path))
    v = next((s for s in done.get("streams", []) if s.get("codec_type") == "video"), {})
    fmt = done.get("format", {})
    return {"runtime": int(round(float(fmt.get("duration", 0)))), "width": v.get("width"), "height": v.get("height"),
            "fps": frac(v.get("avg_frame_rate", "")), "bitrate_kbps": int(int(fmt.get("bit_rate", 0)) / 1000),
            "size_bytes": int(fmt.get("size", 0))}


def prepare(job):
    """Network + image work for one job; returns a library entry (or None if not transcoded yet)."""
    d = os.path.join(out_root, job["id"])
    os.makedirs(d, exist_ok=True)
    m = meta(job["key"])
    base = "media/%s/" % job["id"]
    subs = ext_subs(job, d) or (os.path.exists(os.path.join(d, "en.vtt")) and os.path.getsize(os.path.join(d, "en.vtt")) > 50)
    t = tech(d)
    if not t and PREVIEW:
        t = {"runtime": int(round(float(m.get("duration", 0)) / 1000)), "width": None, "height": None, "fps": None,
             "bitrate_kbps": None, "size_bytes": 0, "pending": True}
    if job.get("show"):
        has_thumb = image(m.get("thumb"), 480, 270, os.path.join(d, "thumb.jpg"))
        if not t:
            return None
        e = {"id": job["id"], "episode": m.get("index"), "season": m.get("parentIndex"), "title": m.get("title"),
             "summary": m.get("summary") or "", "video": base + "movie.mp4",
             "thumb": base + "thumb.jpg" if has_thumb else None,
             "subtitles": [{"lang": "en", "label": "English", "src": base + "en.vtt"}] if subs else []}
        e.update(t)
        return ("episode", job, e)
    is_ep = m.get("type") == "episode"
    if is_ep:  # a standalone holiday special: use the show's poster, the episode still as backdrop
        has_poster = image(m.get("grandparentThumb") or m.get("parentThumb"), 400, 600, os.path.join(d, "poster.jpg"))
        has_backdrop = image(m.get("thumb") or m.get("grandparentArt"), 1280, 720, os.path.join(d, "backdrop.jpg"))
        title = "%s: %s" % (m.get("grandparentTitle"), m.get("title"))
        show_m = meta(m["grandparentRatingKey"]) if m.get("grandparentRatingKey") else {}
        rating = m.get("contentRating") or show_m.get("contentRating")
        genres = [g["tag"] for g in show_m.get("Genre", [])][:4]
    else:
        has_poster = image(m.get("thumb"), 400, 600, os.path.join(d, "poster.jpg"))
        has_backdrop = image(m.get("art"), 1280, 720, os.path.join(d, "backdrop.jpg"))
        title = m.get("title") or job["title"]
        rating = m.get("contentRating")
        genres = [g["tag"] for g in m.get("Genre", [])][:4]
    if not t:
        return None
    e = {"id": job["id"], "title": title, "sortTitle": sort_title(title), "year": m.get("year"),
         "rating": rating, "shelf": job.get("shelf", "family"), "holiday": bool(job.get("holiday", False)),
         "grownups": job.get("shelf") == "grownups" or (rating in GROWNUP_RATINGS),
         "genres": genres, "tagline": m.get("tagline") or None, "summary": m.get("summary") or "",
         "video": base + "movie.mp4", "poster": base + "poster.jpg" if has_poster else None,
         "backdrop": base + "backdrop.jpg" if has_backdrop else None,
         "subtitles": [{"lang": "en", "label": "English", "src": base + "en.vtt"}] if subs else []}
    e.update(t)
    return ("movie", job, e)


def prepare_vault(vjob):
    d = os.path.join(out_root, vjob["id"])
    os.makedirs(d, exist_ok=True)
    m = meta(vjob["key"])
    base = "media/%s/" % vjob["id"]
    has_poster = image(m.get("thumb"), 400, 600, os.path.join(d, "poster.jpg"))
    has_backdrop = image(m.get("art"), 1280, 720, os.path.join(d, "backdrop.jpg"))
    title = m.get("title")
    rating = m.get("contentRating")
    return {"id": vjob["id"], "title": title, "sortTitle": sort_title(title), "year": m.get("year"),
            "rating": rating, "shelf": "vault", "holiday": False, "grownups": rating in GROWNUP_RATINGS,
            "genres": [g["tag"] for g in m.get("Genre", [])][:4], "tagline": m.get("tagline") or None,
            "summary": m.get("summary") or "", "video": "media/videos/" + vjob["file"],
            "poster": base + "poster.jpg" if has_poster else None,
            "backdrop": base + "backdrop.jpg" if has_backdrop else None, "subtitles": [],
            "runtime": int(round(float(m.get("duration", 0)) / 1000)), "width": None, "height": None, "fps": None,
            "bitrate_kbps": None, "size_bytes": vjob.get("size")}


movies, shows = [], {}
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
    results = list(pool.map(prepare, jobs))
    vault_entries = list(pool.map(prepare_vault, vault))
for r in results:
    if not r:
        continue
    kind, job, e = r
    if kind == "movie":
        movies.append(e)
    else:
        s = job["show"]
        if s["slug"] not in shows:
            sm = meta(s["key"])
            sd = os.path.join(out_root, s["slug"])
            base = "media/%s/" % s["slug"]
            has_p = image(sm.get("thumb"), 400, 600, os.path.join(sd, "poster.jpg"))
            has_b = image(sm.get("art"), 1280, 720, os.path.join(sd, "backdrop.jpg"))
            rating = sm.get("contentRating")
            shows[s["slug"]] = {"id": s["slug"], "title": sm.get("title"), "sortTitle": sort_title(sm.get("title") or ""),
                                "year": sm.get("year"), "rating": rating, "grownups": rating in GROWNUP_RATINGS,
                                "genres": [g["tag"] for g in sm.get("Genre", [])][:4], "summary": sm.get("summary") or "",
                                "poster": base + "poster.jpg" if has_p else None,
                                "backdrop": base + "backdrop.jpg" if has_b else None, "_eps": []}
        shows[s["slug"]]["_eps"].append(e)
movies += vault_entries

order = {s["id"]: i for i, s in enumerate(SHELVES)}
movies.sort(key=lambda x: (order.get(x["shelf"], 99), x["sortTitle"].lower()))
show_list = []
for s in sorted(shows.values(), key=lambda x: x["sortTitle"].lower()):
    eps = s.pop("_eps")
    seasons = {}
    for e in eps:
        seasons.setdefault(e["season"], []).append(e)
    s["seasons"] = [{"season": n, "episodes": sorted(seasons[n], key=lambda x: x["episode"] or 0)} for n in sorted(seasons)]
    s["episodeCount"] = len(eps)
    show_list.append(s)

used = {m["shelf"] for m in movies}
lib = {"generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
       "lodge": {"name": "North Pole Lodge"},
       "shelves": [s for s in SHELVES if s["id"] in used],
       "movies": movies, "shows": show_list}
json.dump(lib, open(PREVIEW or os.path.join(out_root, "library.json"), "w"), indent=1, ensure_ascii=False)
new_bytes = sum((m.get("size_bytes") or 0) for m in movies if m["shelf"] != "vault") + \
    sum(e["size_bytes"] for s in show_list for se in s["seasons"] for e in se["episodes"])
print("library.json: %d film(s)/special(s) [%s], %d show(s) with %d episode(s); %.1f GB of new media" % (
    len(movies), ", ".join("%s=%d" % (s["id"], sum(1 for m in movies if m["shelf"] == s["id"])) for s in SHELVES),
    len(show_list), sum(s["episodeCount"] for s in show_list), new_bytes / 1e9))
