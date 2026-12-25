#!/bin/bash
# Wake Screen: turns a Raspberry Pi with a touchscreen into a Wake wall screen.
#
#   curl -fsSL https://raw.githubusercontent.com/Jlambert82/Wake/main/wake-screen/install.sh | bash
#
# Options (after "bash -s --" when piped from curl):
#   --hub https://192.168.1.20   the hub's address, if it isn't https://wake.local
#   --remove                     undo everything this did
#
# What it does:
#   1. Logs in to the desktop by itself when the Pi starts.
#   2. Opens Wake full screen in Chromium, through a start page kept on the Pi, which waits
#      for the hub and shows "Can't reach the hub" instead of a browser error.
#   3. Starts Chromium again if it ever closes.
# Run it as the Pi's normal user (not with sudo); it asks for your password once.
set -euo pipefail

HUB="https://wake.local"
REMOVE=0
while [[ $# -gt 0 ]]; do
    case "$1" in
        --hub) HUB="${2:-}"; shift 2 ;;
        --remove) REMOVE=1; shift ;;
        *) echo "Unknown option: $1" >&2; exit 2 ;;
    esac
done
HUB="${HUB%/}"
[[ "$HUB" =~ ^https?://[^[:space:]/?#]+$ ]] || { echo "The hub address should look like https://wake.local" >&2; exit 2; }
[[ "$(id -u)" -ne 0 ]] || { echo "Run this as the Pi's normal user, without sudo." >&2; exit 1; }

DIR="$HOME/.wake-screen"
AUTOSTART="$HOME/.config/labwc/autostart"
LINE="$DIR/run.sh &"
BASE="${WAKE_SCREEN_BASE:-https://raw.githubusercontent.com/Jlambert82/Wake/main/wake-screen}"
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }

if [[ "$REMOVE" -eq 1 ]]; then
    say "Removing Wake Screen…"
    [[ -f "$AUTOSTART" ]] && sed -i "\#$DIR/run.sh#d" "$AUTOSTART"
    pkill -f "$DIR/run.sh" 2>/dev/null || true
    rm -rf "$DIR"
    echo "Done. The Pi still logs in by itself; change that in: sudo raspi-config › System Options › Boot / Auto Login."
    exit 0
fi

# ---- checks ----
if ! command -v labwc >/dev/null 2>&1; then
    echo "This needs Raspberry Pi OS with desktop, version Bookworm or newer (it uses the labwc desktop)." >&2
    echo "Older systems: put a new card in with Raspberry Pi Imager › Raspberry Pi OS (64-bit) with desktop." >&2
    exit 1
fi
CHROMIUM="$(command -v chromium || command -v chromium-browser || true)"
if [[ -z "$CHROMIUM" ]]; then
    say "Installing Chromium…"
    sudo apt-get update -qq && sudo apt-get install -y -qq chromium
    CHROMIUM="$(command -v chromium || command -v chromium-browser)"
fi

# ---- files ----
say "Setting up Wake Screen for $HUB"
mkdir -p "$DIR" "$(dirname "$AUTOSTART")"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
if [[ -n "$HERE" && -f "$HERE/start.html" ]]; then
    cp "$HERE/start.html" "$DIR/start.html"
else
    curl -fsSL "$BASE/start.html" -o "$DIR/start.html"
fi
grep -q "Looking for your hub" "$DIR/start.html" || { echo "Couldn't get the start page. Check the Pi is online and try again." >&2; exit 1; }

cat > "$DIR/run.sh" <<RUN
#!/bin/bash
# Wake Screen launcher, started by the desktop (~/.config/labwc/autostart). Made by install.sh.
HUB="$HUB"
PROFILE="$DIR/chromium"
while true; do
    # After a power cut, Chromium would ask to restore pages; tell it the last run was fine.
    sed -i 's/"exit_type":"Crashed"/"exit_type":"Normal"/; s/"exited_cleanly":false/"exited_cleanly":true/' "\$PROFILE/Default/Preferences" 2>/dev/null
    # --ignore-certificate-errors: the Wake Gateway uses its own private certificate.
    #   This screen only ever opens your hub, so that's fine here; don't use it for browsing.
    # --test-type hides the warning bar that flag would otherwise show.
    "$CHROMIUM" --kiosk --user-data-dir="\$PROFILE" --no-first-run --noerrdialogs --disable-infobars \\
        --disable-session-crashed-bubble --disable-features=Translate,TranslateUI,OverscrollHistoryNavigation \\
        --overscroll-history-navigation=0 --disable-pinch --password-store=basic \\
        --ignore-certificate-errors --test-type --check-for-update-interval=31536000 \\
        "file://$DIR/start.html?hub=\$HUB"
    sleep 3
done
RUN
chmod +x "$DIR/run.sh"

# ---- start with the desktop ----
touch "$AUTOSTART"
# An earlier hand-made kiosk line would open a second browser: turn it off.
if grep -q -- "--kiosk" <<< "$(grep -vF "$DIR/run.sh" "$AUTOSTART" | grep -v '^[[:space:]]*#' || true)"; then
    sed -i -E "\#$DIR/run.sh#b; /^[[:space:]]*#/b; /--kiosk/s/^/# (turned off by Wake Screen) /" "$AUTOSTART"
    echo "Turned off an older kiosk line in $AUTOSTART."
fi
grep -qF "$LINE" "$AUTOSTART" || echo "$LINE" >> "$AUTOSTART"
chmod +x "$AUTOSTART"

# ---- log in by itself ----
if command -v raspi-config >/dev/null 2>&1; then
    say "Turning on automatic login (asks for your password)…"
    sudo raspi-config nonint do_boot_behaviour B4 || echo "Couldn't change it. Do it by hand: sudo raspi-config › System Options › Boot / Auto Login › Desktop Autologin."
fi

say "Wake Screen is ready."
cat <<DONE
Restart the Pi to start it:  sudo reboot

The screen then shows a QR code. Scan it with your phone, while signed in to Wake
as the home's owner, and choose the room. The screen signs in by itself.

To close Wake on the screen: SSH in and run  pkill -f wake-screen  (it opens again at the next restart).
To undo all of this:  curl -fsSL $BASE/install.sh | bash -s -- --remove
DONE
