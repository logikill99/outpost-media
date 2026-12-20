# North Pole Lodge checks

End-to-end tests for the Pi, run from this Mac.

1. Join the Wi-Fi **North Pole Lodge** (no password).
2. Double-click `check-lodge.command`, or in Terminal: `cd` here and run `node run.mjs`.
   Or let `bash run-on-lodge.sh` join the Lodge Wi-Fi, run everything and put you back on your usual Wi-Fi.

First time: `npm install` here (installs playwright-core; it drives your installed Google Chrome).

Takes about 6 minutes. It finishes with a pass/fail summary; details and screenshots land in `reports/<time>/`.

| suite   | what it checks |
|---------|----------------|
| wifi    | this Mac is on the Lodge network, on 802.11n, with a usable link rate and signal |
| net     | the Pi answers at 10.0.0.1; the Lodge's DNS answers northpole.local and every other name with 10.0.0.1; a new device's captive-portal probes pop up the welcome card, and once the card has been shown they answer "online" so it stops popping up; compression and caching headers; the old Outpost app is switched off |
| media   | library.json is valid; every video, poster, still and subtitle it names exists; seeking (byte ranges) works on every video; videos start without downloading the whole file; nothing is over 720p or 5 Mbit/s |
| speed   | download speed for one viewer and for two at once, compared with the busiest moment of the most demanding title |
| pages   | every page (home, cinema, each show, the watch page, workshop, each game, fireside, welcome) on a phone and a laptop: no errors, no sideways scroll, nothing fetched from outside the Lodge |
| cinema  | every film and show is listed; a film plays, jumps to 62%, shows captions, saves its place and resumes after reload; a show page lists episodes; an episode plays and Up next offers the next one |
| games   | each of the 8 Workshop games loads, starts and runs, on phone and laptop |
| viewers | two devices play different titles at once for 45 seconds without stalling |

Options: `--only net,media` (pick suites), `--quick` (about 2 minutes), `--headed` (watch the browser),
`--url http://…/` (another address).

Without the Lodge Wi-Fi it stops at the first check with "is this Mac on the North Pole Lodge Wi-Fi?".
The macOS network name is hidden unless Terminal has Location access; everything else still runs.
