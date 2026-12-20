#!/bin/bash
# Join the North Pole Lodge Wi-Fi, run the full test suite against the Pi, then go back to the home Wi-Fi.
# usage: bash run-on-lodge.sh [--quick]
cd "$(dirname "$0")"
IF=$(networksetup -listallhardwareports | awk '/Wi-Fi/{getline; print $2}')
SSID="North Pole Lodge"
on_lodge() { ipconfig getifaddr "$IF" 2>/dev/null | grep -q '^10\.0\.0\.'; }
join() { networksetup -setairportnetwork "$IF" "$SSID" >/dev/null 2>&1; }

echo "Joining \"$SSID\" on $IF ..."
join
for i in $(seq 1 120); do on_lodge && break; sleep 1; [ $((i % 10)) = 0 ] && join; done
if ! on_lodge; then
  echo "Could not get an address from the Lodge (still $(ipconfig getifaddr "$IF")). Is the Pi on?"
  networksetup -setairportpower "$IF" off; sleep 2; networksetup -setairportpower "$IF" on
  exit 1
fi
echo "On the Lodge: $(ipconfig getifaddr "$IF")"

# macOS leaves networks without internet; keep pulling it back while the tests run
( while sleep 3; do on_lodge || { echo "  (macOS switched away; re-joining the Lodge)"; join; }; done ) &
KEEP=$!

node run.mjs "$@" &
NODE=$!
if [ -n "$LODGE_MAX" ]; then ( sleep "$LODGE_MAX"; kill $NODE 2>/dev/null && echo "  (time limit of ${LODGE_MAX}s reached; stopping)" ) & CAP=$!; fi
wait $NODE; rc=$?
[ -n "$CAP" ] && kill $CAP 2>/dev/null

kill $KEEP 2>/dev/null; wait $KEEP 2>/dev/null
echo "Going back to your usual Wi-Fi ..."
networksetup -setairportpower "$IF" off; sleep 2; networksetup -setairportpower "$IF" on
for i in $(seq 1 30); do ipconfig getifaddr "$IF" >/dev/null 2>&1 && ! on_lodge && break; sleep 1; done
echo "Wi-Fi now: $(ipconfig getifaddr "$IF")   (test exit code $rc)"
exit $rc
