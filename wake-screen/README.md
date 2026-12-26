# Wake Screen

Turns a Raspberry Pi with a touchscreen into a Wake wall screen. It isn't an add-on: it runs on
the Pi, and Wake itself comes from the hub, so every screen updates when the Wake Gateway does.

## What you need

- A Raspberry Pi 4 or 5 with a touchscreen
- **Raspberry Pi OS (64-bit) with desktop**, Bookworm or newer, on the same network as the hub
- Wake Gateway **1.2.0** or newer on the hub (for QR setup and the start page)

## Install

On the Pi, open Terminal (or SSH in) as the normal user and run:

```
curl -fsSL https://raw.githubusercontent.com/Jlambert82/Wake/main/wake-screen/install.sh | bash
```

If the hub isn't at `https://wake.local`, add its address:

```
curl -fsSL https://raw.githubusercontent.com/Jlambert82/Wake/main/wake-screen/install.sh | bash -s -- --hub https://192.168.1.20
```

Then restart the Pi (`sudo reboot`).

Wake opens in its own window, so the Pi's desktop stays reachable. To lock it full screen
instead (Wake always on, reopened if it's closed), add `--kiosk`:

```
curl -fsSL https://raw.githubusercontent.com/Jlambert82/Wake/main/wake-screen/install.sh | bash -s -- --kiosk
```

## Set it up

1. The screen shows a QR code.
2. Scan it with your phone's camera. It opens Wake on the phone; sign in as the home's owner or an admin if asked.
3. Choose the room the screen is in, and tap **Set up screen**.
4. The screen signs in by itself and shows that room's devices first.

Or tap **Sign in with a password instead** and sign in as yourself, which keeps Settings on the screen.

The screen signs itself in. It can switch lights and run scenes, but it can't change settings or be
used away from home. Change its name, room, brightness and Light / Dark, or remove it, in
Wake › Settings › Screens (and in the Wake app). Routines can change its brightness and look too:
they're the helpers named after the screen, in its room.

## What's on the Pi

| File | What it does |
|---|---|
| `~/.wake-screen/run.sh` | Waits for the hub, then opens Wake in its own window; opens it again only if it crashes (with `--kiosk`: locked full screen, always reopened) |
| `~/.wake-screen/helper.py` | The screen's own software, at 127.0.0.1:8765 (only reachable from the Pi): serves the start page, checks the network and the hub, joins Wi-Fi, and sets the screen's real brightness for Wake |
| `~/.wake-screen/start.html` | The start page: waits for the hub, says "No Wi-Fi" (with a Wi-Fi picker) or "Can't reach the hub", and opens Wake when the hub answers |
| `~/.wake-screen/chromium/` | The screen's browser data, including its sign-in |
| `~/.config/labwc/autostart` | Starts `run.sh` with the desktop |

The installer also turns on automatic login to the desktop, and sets up brightness control:
it lets the helper change the backlight (`/etc/udev/rules.d/90-wake-backlight.rules`), and installs
`ddcutil` for HDMI monitors that accept brightness commands (DDC/CI).

## The screen menu

The gear at the top of Wake on the screen has:
- **Appearance:** Auto, Light or Dark
- **Brightness:** the screen's own backlight or monitor brightness where it allows it; otherwise Wake dims the picture
- **Full screen:** on or off (when not in `--kiosk` mode)
- **Wake Settings:** when an owner or admin is signed in
- **Sign out of this screen:** back to the QR code

## When something's wrong

- **No Wi-Fi:** the screen says so and shows a **Wi-Fi** button: pick your network and type its password with the on-screen keyboard.
- **Can't reach the hub:** the screen shows which Wi-Fi it's on, keeps trying, and opens Wake by itself when the hub is back. If Wake was already open, it shows "Can't reach the hub" for 20 seconds, then goes to this start page.
- **Removed in Settings › Screens:** the screen goes back to its setup code and says it was removed.

## Good to know

- **Screen sleep:** `sudo raspi-config` › Display Options › Screen Blanking. On, the screen turns off after 10 minutes and wakes when touched.
- **Close Wake:** close its window. It opens again at the next restart. In `--kiosk` mode: SSH in and run `pkill -f wake-screen`.
- **Switch between window and kiosk:** run the installer again, with or without `--kiosk`.
- **Undo everything:** `curl -fsSL https://raw.githubusercontent.com/Jlambert82/Wake/main/wake-screen/install.sh | bash -s -- --remove`
- **Certificate:** the Wake Gateway uses its own private certificate, so the screen's browser is told not to check certificates. It only ever opens your hub.
- **In a normal browser:** `https://<hub>/?screen=1` turns any browser into a screen, and `?screen=0` turns it back.
