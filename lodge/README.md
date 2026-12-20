# North Pole Lodge

A Christmas makeover of outpost-media. It is the same Pi Zero 2 W and the same open Wi-Fi access point, but the Pi now serves a static holiday site instead of the Flask app:

- **Cinema**: holiday films plus a couple of TV shows. It has shelves, show and season pages, captions, resume-where-you-stopped, and "Up next" for episodes.
- **Workshop**: 8 original browser games (Chimney Run, Cocoa Catch, Tinsel Twins, Light the Tree, Snow Fort Showdown, Elf Slalom, Wrap Rush, Jingle Jumble).
- **Fireside**: a crackling fireplace.
- **Welcome card**: the captive-portal page. A device sees it once, and it stays away for a week.

Wi-Fi name: **North Pole Lodge** (open network). Address: `http://10.0.0.1/` or `http://northpole.local/`. Hostname: `northpole`.

Everything runs offline: there are no external requests and nothing is collected. The site is plain HTML, CSS and ES5 JavaScript with relative URLs, served by Caddy.

## Layout

| folder | what |
|---|---|
| `site/` | the static site; it goes in `/home/outpost/lodge` |
| `deploy/` | configs and services, laid out at their paths on the Pi |
| `media-tools/` | Plex → 720p MP4 pipeline that builds `library.json` (runs on a Mac) |
| `tests/` | end-to-end checks run from a Mac joined to the Lodge Wi-Fi |

## What changes on the Pi

| file | change |
|---|---|
| `/etc/hostapd/hostapd.conf` | SSID `North Pole Lodge`, `wmm_enabled=1` (otherwise the Outpost settings: 802.11n, channel 6, client isolation) |
| `/etc/dnsmasq.d/outpost.conf` | Outpost's wildcard DNS and DHCP, plus `northpole.local`/`northpole` → 10.0.0.1 and `no-hosts` (otherwise the Pi's own `/etc/hosts` answers `127.0.1.1` for its name) |
| `/etc/caddy/Caddyfile` | `/media/*` served from `/home/outpost/outpost-media`, and everything else from `/home/outpost/lodge`; captive probes go to lodge-portal |
| `/etc/systemd/system/outpost-caddy.service` | no longer requires the Flask `outpost.service` |
| `/etc/systemd/system/lodge-portal.service` + `/home/outpost/lodge-portal/portal.py` | the welcome-card memory (below) |
| `/etc/hostname`, `/etc/hosts`, `/etc/cloud/cloud.cfg.d/99-northpole.cfg` | hostname `northpole`; `preserve_hostname: true` stops cloud-init from putting the old name back on every boot |
| `outpost.service` | disabled. The Flask app's files are untouched. |

### Welcome card that doesn't nag

Phones and laptops test for internet right after joining Wi-Fi (`/hotspot-detect.html`, `/generate_204`, `/connecttest.txt`, …). Caddy hands those requests to `portal.py`, a standard-library Python server on `127.0.0.1:8053`:

- A device it hasn't seen is redirected to `/portal/`, which makes the welcome card pop up.
- The card page calls `/portal/welcome` as soon as it loads. From then on, that device (keyed by MAC address from the ARP table, or by IP if that's missing) gets the normal "online" answers for 7 days. The pop-up shows **Done** and stops coming back, whether you tap through or just close it.
- The memory is kept in `/var/lib/lodge-portal/welcomed.json`, so it survives reboots.
- `/portal/status` shows whether this device is remembered; `/portal/forget` clears it (the tests use this).
- If `portal.py` is down, Caddy falls back to the plain redirect, so the card still appears.

## Install on an Outpost Pi

Start from a Pi already set up with `scripts/setup.sh`. Run these from this folder on the Pi:

```bash
# Keep the Outpost configs so lodge-revert.sh can restore them.
# Backups never go inside a *.d folder: dnsmasq reads every file in dnsmasq.d and refuses to start on duplicates.
sudo mkdir -p /etc/outpost-backup
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.outpost-backup
sudo cp /etc/hostapd/hostapd.conf /etc/hostapd/hostapd.conf.outpost-backup
sudo cp /etc/systemd/system/outpost-caddy.service /etc/systemd/system/outpost-caddy.service.outpost-backup
sudo cp /etc/dnsmasq.d/outpost.conf /etc/outpost-backup/dnsmasq-outpost.conf
sudo cp /etc/cloud/templates/hosts.debian.tmpl /etc/outpost-backup/hosts.debian.tmpl

# Configs, site, welcome-card service
sudo cp -r deploy/etc/. /etc/
sudo install -d -o outpost -g outpost /home/outpost/lodge /home/outpost/lodge-portal
sudo rsync -a site/ /home/outpost/lodge/
sudo install -o outpost -g outpost -m 755 deploy/home/outpost/lodge-portal/portal.py /home/outpost/lodge-portal/
sudo install -o outpost -g outpost -m 755 deploy/home/outpost/lodge-revert.sh /home/outpost/
sudo sed -i 's/^hostname: .*/hostname: northpole/' /boot/firmware/user-data
sudo systemctl daemon-reload
sudo systemctl disable outpost.service
sudo systemctl enable lodge-portal.service

# Check before rebooting
sudo dnsmasq --test && sudo caddy validate --config /etc/caddy/Caddyfile
sudo reboot
```

To go back to Outpost, run `sudo bash ~/lodge-revert.sh`, then reboot.

## Media

`media-tools/` runs on a Mac with ffmpeg. Set `PLEX_URL` (for example `http://192.168.1.10:32400`) to a Plex server that answers on the LAN.

1. `make_jobs.py jobs.json <shelf> <rating keys | show:KEY ...>` builds a job list. It picks English audio and subtitles automatically.
2. `transcode.py jobs.json out/ src/ [dl] [enc] [--vt]` downloads and encodes. Two pools can share one job list from opposite ends (`--reverse --tag --avoid`). Sources over a size limit stream straight from Plex (`--stream-over GB`).
3. `build_library.py out/ jobs.json ...` fetches posters, stills and English WebVTT captions, then writes `out/library.json`.
4. Copy `out/` to `/home/outpost/outpost-media/media/` on the Pi.

Encode target, sized for 802.11n with one or two viewers:
- Video: 720p maximum (never upscaled), H.264 High L4.0, 8-bit 4:2:0, source frame rate (60 fps sources stay at 60), capped at 4.5 Mbit/s.
- Audio: AAC stereo 160k, loudness normalised.
- Files use `+faststart`, so playback and seeking start immediately.
- HDR sources are tone-mapped to SDR.

## Tests

See `tests/README.md`. From a Mac:

```bash
cd tests
npm install
bash run-on-lodge.sh
```

`run-on-lodge.sh` joins the Lodge Wi-Fi, runs everything (about 6 minutes) and puts the Mac back on its usual Wi-Fi. It covers the network, DNS, the captive pop-up and its memory, every media file (ranges, faststart, bitrate, captions), Wi-Fi throughput for one and two viewers, every page on phone and laptop sizes, cinema playback, seek, resume and Up next, all 8 games, and two simultaneous viewers.
