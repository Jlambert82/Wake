# Wake add-ons

Turns a fresh Home Assistant hub into a Wake hub.

## Install

1. **Add Wake to your hub.** On a phone or computer on the same network as the hub, tap:

   [![Add the Wake repository to your Home Assistant.](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FJlambert82%2FWake)

   The first time, it asks for your hub's address (`http://homeassistant.local:8123`). Then select **Add**.
   Or add it by hand: Settings › Apps › **App store** › ⋮ › **Repositories**, paste
   `https://github.com/Jlambert82/Wake` and select **Add**.
2. **Install Wake Setup and press Start.** It installs Wake Gateway, the status light and Music Assistant,
   turns on encrypted daily backups, and renames the hub to `wake.local`. When it's done, a
   "Wake Setup finished" notification lists what it did. **Save the backup key it shows.**
3. **Open Wake** at `https://wake.local/`, or in the Wake app on a phone on the same Wi-Fi.

Nothing has to be changed in Home Assistant's own settings. For the best setup, turn on
**Trust X-Forwarded-For** in Settings › System › Network › HTTP server › Reverse proxy and add
`172.30.32.0/23` to **Trusted proxies**, so Home Assistant sees each device's own address.

## What's here

| Folder | Add-on | What it does |
|---|---|---|
| `wake-hub-setup` | Wake Setup | Gets a new hub ready for Wake in one run. Safe to run again. |
| `wake-gateway` | Wake Gateway | Serves the Wake website over HTTPS and guards Home Assistant's sign-in |
| `wake-status` | Wake Status Light | Drives the blink(1) status light (add this folder when it's ready) |
| `wake-screen` | (not an add-on) | Turns a Raspberry Pi with a touchscreen into a Wake wall screen. See its README. |

The Wake website lives inside the gateway, in `wake-gateway/www`. Don't add a separate website
folder at the top level: Home Assistant treats every top-level folder with a `config.yaml` as an add-on.

## Changing an add-on

Raise its `version` in its `config.yaml` every time you change it, or hubs won't see the update,
and add a line to its `CHANGELOG.md`.

## Testing the gateway and wall screens without a hub

`tests/gateway_pair_test.sh` checks the screen-setup drop box and `/wake-ping` against nginx with njs and
a pretend Home Assistant. `tests/screen_test.py` runs the wall screen in Chrome (QR setup, touch
scrolling, "Can't reach the hub", the light screen) against the demo hub. Each file says how to run it.

## Testing Wake Setup without a hub

```
pip install aiohttp
mkdir -p /tmp/wake-test && cd /tmp/wake-test && python3 /path/to/tests/run_test.py
```

It runs Wake Setup three times against a pretend hub: a fresh hub on port 8123, a second run that
must change nothing, and a newer hub on port 80 with an old `http:` section that must be reported
but never edited.
