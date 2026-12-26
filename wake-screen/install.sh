#!/bin/bash
# Wake Screen: turns a Raspberry Pi with a touchscreen into a Wake wall screen.
#
#   curl -fsSL https://raw.githubusercontent.com/Jlambert82/Wake/main/wake-screen/install.sh | bash
#
# Options (after "bash -s --" when piped from curl):
#   --hub https://192.168.1.20   the hub's address, if it isn't https://wake.local
#   --kiosk                      lock it: always full screen, and reopen Wake if it's closed
#   --remove                     undo everything this did
#
# What it does:
#   1. Logs in to the desktop by itself when the Pi starts.
#   2. Starts the screen's helper (helper.py, kept up to date by itself): a start page that works without the hub or the
#      network ("No Wi-Fi" with a Wi-Fi picker, "Can't reach the hub"), and the screen's real
#      brightness where the screen allows it (official Pi touch displays; HDMI monitors with DDC/CI).
#   3. Opens the start page in its own window; it opens Wake when the hub answers. Full screen
#      is a switch in Wake's screen menu (the gear). With --kiosk it's locked full screen instead.
# Run it as the Pi's normal user (not with sudo); it asks for your password once.
set -euo pipefail

HUB="https://wake.local"
REMOVE=0
MODE=window
while [[ $# -gt 0 ]]; do
    case "$1" in
        --hub) HUB="${2:-}"; shift 2 ;;
        --kiosk) MODE=kiosk; shift ;;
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
    [[ -f /etc/udev/rules.d/90-wake-backlight.rules ]] && sudo rm -f /etc/udev/rules.d/90-wake-backlight.rules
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
for f in start.html helper.py; do
    if [[ -n "$HERE" && -f "$HERE/$f" ]]; then cp "$HERE/$f" "$DIR/$f"; else curl -fsSL "$BASE/$f" -o "$DIR/$f"; fi
done
grep -q "Looking for your hub" "$DIR/start.html" && grep -q "Wake Screen helper" "$DIR/helper.py" \
    || { echo "Couldn't download Wake Screen. Check the Pi is online and try again." >&2; exit 1; }
chmod +x "$DIR/helper.py"

cat > "$DIR/run.sh" <<RUN
#!/bin/bash
# Wake Screen launcher, started by the desktop (~/.config/labwc/autostart). Made by install.sh.
HUB="$HUB"
MODE="$MODE"     # window, or kiosk (locked full screen); run install.sh again to change it
PROFILE="$DIR/chromium"
# The screen's helper (one copy, restarted if it stops): the start page, Wi-Fi and brightness.
if ! pgrep -f "$DIR/helper.py" >/dev/null; then
    ( while true; do WAKE_HUB="\$HUB" python3 "$DIR/helper.py" >/dev/null 2>&1; sleep 2; done ) &
fi
# Keep this screen's own software up to date, quietly, from where install.sh came from.
# A new copy is only used when it's complete and runs; then the helper restarts with it.
(
    sleep 60
    for f in helper.py start.html; do curl -fsSL --max-time 30 "$BASE/\$f" -o "$DIR/\$f.new" || exit 0; done
    python3 -m py_compile "$DIR/helper.py.new" 2>/dev/null && grep -q "Wake Screen helper" "$DIR/helper.py.new" \
        && grep -q "Looking for your hub" "$DIR/start.html.new" || { rm -f "$DIR"/*.new; exit 0; }
    if cmp -s "$DIR/helper.py.new" "$DIR/helper.py" && cmp -s "$DIR/start.html.new" "$DIR/start.html"; then rm -f "$DIR"/*.new; exit 0; fi
    mv "$DIR/start.html.new" "$DIR/start.html"; mv "$DIR/helper.py.new" "$DIR/helper.py"
    pkill -f "python3 $DIR/helper.py" || true      # its loop above starts the new one
) >/dev/null 2>&1 &
START="http://127.0.0.1:8765/"
for _ in \$(seq 50); do curl -s -o /dev/null "\$START" && break; sleep 0.2; done
# --ignore-certificate-errors: the Wake Gateway uses its own private certificate. This screen
#   only ever opens your hub, so that's fine here; don't use it for browsing. --test-type hides
#   the warning bar that flag would otherwise show. The Local/PrivateNetworkAccess features are
#   off so the Wake page can reach the brightness helper on this Pi without a prompt.
FLAGS=(--user-data-dir="\$PROFILE" --no-first-run --noerrdialogs --disable-infobars
    --disable-session-crashed-bubble --overscroll-history-navigation=0 --disable-pinch --password-store=basic
    --disable-features=Translate,TranslateUI,OverscrollHistoryNavigation,LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults
    --ignore-certificate-errors --test-type --check-for-update-interval=31536000)
while true; do
    # After a power cut, Chromium would ask to restore pages; tell it the last run was fine.
    sed -i 's/"exit_type":"Crashed"/"exit_type":"Normal"/; s/"exited_cleanly":false/"exited_cleanly":true/' "\$PROFILE/Default/Preferences" 2>/dev/null
    # Both open the start page, which waits for the hub (or helps with Wi-Fi), then opens Wake.
    if [[ "\$MODE" == kiosk ]]; then
        "$CHROMIUM" --kiosk "\${FLAGS[@]}" "\$START"
        sleep 3; continue                     # locked: always comes back
    fi
    "$CHROMIUM" --app="\$START" --start-maximized "\${FLAGS[@]}" && break   # closed on purpose: stay closed
    sleep 3                                   # it crashed: open it again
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

# ---- brightness: let the helper set the backlight, and talk to HDMI monitors (DDC/CI) ----
say "Setting up brightness control (asks for your password)…"
echo 'SUBSYSTEM=="backlight", ACTION=="add", RUN+="/bin/chmod 666 /sys%p/brightness"' | sudo tee /etc/udev/rules.d/90-wake-backlight.rules >/dev/null
for b in /sys/class/backlight/*/brightness; do [[ -e "$b" ]] && sudo chmod 666 "$b"; done
# wlr-randr turns the picture for Landscape / Portrait (in Wake's screen menu).
command -v wlr-randr >/dev/null 2>&1 || sudo apt-get install -y -qq wlr-randr >/dev/null 2>&1 || echo "Couldn't install wlr-randr; turning the screen from Wake won't work."
if ! command -v ddcutil >/dev/null 2>&1; then sudo apt-get install -y -qq ddcutil >/dev/null 2>&1 || echo "Couldn't install ddcutil; Wake will dim the picture on HDMI monitors instead."; fi
echo i2c-dev | sudo tee /etc/modules-load.d/wake-screen.conf >/dev/null
sudo modprobe i2c-dev 2>/dev/null || true
getent group i2c >/dev/null && sudo usermod -aG i2c "$USER"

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
(Or tap "Sign in with a password instead" to sign in as yourself, with Settings.)

The gear at the top of Wake has Light/Dark, brightness, Landscape/Portrait and full screen.
DONE
if [[ "$MODE" == kiosk ]]; then
    echo "Locked full screen. To close it: SSH in and run  pkill -f wake-screen"
else
    echo "Wake opens in a window you can close; it opens again at the next restart."
    echo "To lock it full screen instead, run this again with:  bash -s -- --kiosk"
fi
cat <<DONE
To undo all of this:  curl -fsSL $BASE/install.sh | bash -s -- --remove
DONE
