#!/usr/bin/env python3
"""North Pole Lodge welcome-card memory.

Phones and laptops check for internet right after joining Wi-Fi by fetching a
known URL (captive.apple.com/hotspot-detect.html, /generate_204, ...). DNS on
the Lodge points every name at 10.0.0.1, so Caddy hands those checks to this
little server on 127.0.0.1:8053.

* A device that has not seen the welcome card yet is redirected to /portal/,
  which makes the phone pop the card up.
* As soon as the card has been shown (the page calls /portal/welcome), the
  device is remembered for a week: its checks get the normal "all good"
  answers, so the pop-up shows a Done button and does not come back.

Devices are remembered by Wi-Fi MAC address (from the ARP table), falling back
to IP. State lives in /var/lib/lodge-portal/welcomed.json so it survives reboots.
Standard library only.
"""
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LISTEN = ("127.0.0.1", 8053)
STATE_DIR = os.environ.get("STATE_DIRECTORY", "/var/lib/lodge-portal").split(":")[0]
STATE = os.path.join(STATE_DIR, "welcomed.json")
REMEMBER_SECONDS = 7 * 24 * 3600
PORTAL = "http://10.0.0.1/portal/"
HOME = "http://10.0.0.1/"

APPLE_OK = "<HTML><HEAD><TITLE>Success</TITLE></HEAD><BODY>Success</BODY></HTML>"
# What each operating system expects to see when there is "internet".
ALL_GOOD = {
    "/hotspot-detect.html": (200, "text/html", APPLE_OK),
    "/library/test/success.html": (200, "text/html", APPLE_OK),
    "/generate_204": (204, None, ""),
    "/gen_204": (204, None, ""),
    "/connecttest.txt": (200, "text/plain", "Microsoft Connect Test"),
    "/ncsi.txt": (200, "text/plain", "Microsoft NCSI"),
    "/success.txt": (200, "text/plain", "success\n"),
    "/canonical.html": (200, "text/html",
                        '<meta http-equiv="refresh" content="0;url=https://support.mozilla.org/kb/captive-portal"/>'),
    "/redirect": None,  # Windows opens this in a browser: send it to the Lodge.
}

lock = threading.Lock()
welcomed = {}  # device key -> unix time it was welcomed


def load():
    global welcomed
    try:
        with open(STATE) as f:
            data = json.load(f)
        now = time.time()
        welcomed = {k: float(v) for k, v in data.items() if now - float(v) < REMEMBER_SECONDS}
    except (OSError, ValueError, AttributeError):
        welcomed = {}


def save():
    try:
        os.makedirs(STATE_DIR, exist_ok=True)
        tmp = STATE + ".tmp"
        with open(tmp, "w") as f:
            json.dump(welcomed, f)
        os.replace(tmp, STATE)
    except OSError:
        pass  # memory still works until the next reboot


def mac_for(ip):
    try:
        with open("/proc/net/arp") as f:
            next(f)
            for line in f:
                parts = line.split()
                if len(parts) >= 4 and parts[0] == ip and parts[3] != "00:00:00:00:00:00":
                    return parts[3].lower()
    except OSError:
        pass
    return None


class Handler(BaseHTTPRequestHandler):
    server_version = "LodgePortal/1"
    sys_version = ""

    def log_message(self, fmt, *args):
        pass  # keep the SD card quiet

    def client_ip(self):
        fwd = self.headers.get("X-Forwarded-For", "")
        return fwd.split(",")[0].strip() if fwd else self.client_address[0]

    def key(self):
        ip = self.client_ip()
        mac = mac_for(ip)
        return ("mac:" + mac) if mac else ("ip:" + ip)

    def is_welcomed(self, key):
        with lock:
            t = welcomed.get(key)
            return t is not None and time.time() - t < REMEMBER_SECONDS

    def reply(self, status, ctype=None, body="", headers=None):
        data = body.encode()
        self.send_response(status)
        if ctype:
            self.send_header("Content-Type", ctype + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD" and status != 204:
            self.wfile.write(data)

    def route(self):
        path = self.path.split("?", 1)[0]
        query = self.path.split("?", 1)[1] if "?" in self.path else ""
        key = self.key()

        if path == "/portal/welcome":
            with lock:
                welcomed[key] = time.time()
                save()
            if "go=1" in query:
                return self.reply(302, headers={"Location": HOME})
            return self.reply(204)

        if path == "/portal/forget":
            with lock:
                welcomed.pop(key, None)
                save()
            return self.reply(204)

        if path == "/portal/status":
            ok = self.is_welcomed(key)
            body = json.dumps({"welcomed": ok, "device": key.split(":", 1)[0],
                               "remember_hours": REMEMBER_SECONDS // 3600})
            return self.reply(200, "application/json", body)

        if path in ALL_GOOD:
            if not self.is_welcomed(key):
                return self.reply(302, headers={"Location": PORTAL})
            answer = ALL_GOOD[path]
            if answer is None:
                return self.reply(302, headers={"Location": HOME})
            return self.reply(*answer)

        return self.reply(404, "text/plain", "not found\n")

    def do_GET(self):
        self.route()

    def do_HEAD(self):
        self.route()

    def do_POST(self):
        self.route()


def main():
    load()
    httpd = ThreadingHTTPServer(LISTEN, Handler)
    httpd.daemon_threads = True
    httpd.serve_forever()


if __name__ == "__main__":
    main()
