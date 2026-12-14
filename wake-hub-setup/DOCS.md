# Wake Setup

Gets a new Home Assistant hub ready for Wake. Press **Start** once and watch the **Log** tab.
When it's done, a notification in Home Assistant lists what it did and anything left for you.

## What it does

Each step checks first and only changes what's missing, so it's safe to run again.

1. **Settings for Wake Gateway.** Adds `use_x_forwarded_for` and `trusted_proxies` to
   `configuration.yaml` (the old file is kept as `configuration.yaml.wake-backup`), checks the
   settings, then restarts Home Assistant. If the check fails, the old file goes back.
2. **Wake Gateway, Wake Status Light and Music Assistant.** Installs each one, turns on
   *Start on boot* and *Watchdog*, and starts it. Plug the blink(1) light in before running.
3. **Wake attention switch** (`input_boolean.wake_attention`).
4. **Daily backups** on the hub, keeping the last 7.
5. **Hub name.** Renames the hub so it's at `wake.local` (change it in the options).
6. **Music Assistant** is connected to Home Assistant for you.

Turn any step off in the **Configuration** tab.

## What it can't do for you

- Keep a backup copy off the hub (Home Assistant Cloud or a network drive).
- Sign in to Spotify inside Music Assistant.
- Reserve the hub's address in your router (Wake finds the hub by name, so this is optional).
