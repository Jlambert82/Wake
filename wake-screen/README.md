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

## Set it up

1. The screen shows a QR code.
2. Scan it with your phone's camera. It opens Wake on the phone; sign in as the home's owner or an admin if asked.
3. Choose the room the screen is in, and tap **Set up screen**.
4. The screen signs in by itself and shows that room's devices first.

The screen gets its own account (named after the room). It can switch lights and run scenes, but
it isn't an admin and can't be used away from home. To remove a screen, delete its account in
Wake › Settings › People.

## What's on the Pi

| File | What it does |
|---|---|
| `~/.wake-screen/run.sh` | Opens Chromium full screen, and opens it again if it ever closes |
| `~/.wake-screen/start.html` | Waits for the hub, and says "Can't reach the hub" instead of a browser error |
| `~/.wake-screen/chromium/` | The screen's browser data, including its sign-in |
| `~/.config/labwc/autostart` | Starts `run.sh` with the desktop |

The installer also turns on automatic login to the desktop.

## Good to know

- **Screen sleep:** `sudo raspi-config` › Display Options › Screen Blanking. On, the screen turns off after 10 minutes and wakes when touched.
- **Close Wake on the screen:** SSH in and run `pkill -f wake-screen`. It opens again at the next restart.
- **Undo everything:** `curl -fsSL https://raw.githubusercontent.com/Jlambert82/Wake/main/wake-screen/install.sh | bash -s -- --remove`
- **Certificate:** the Wake Gateway uses its own private certificate, so the screen's browser is told not to check certificates. It only ever opens your hub.
- **In a normal browser:** `https://<hub>/?screen=1` turns any browser into a screen, and `?screen=0` turns it back.
