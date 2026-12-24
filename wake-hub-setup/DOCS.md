# Wake Setup

Gets a new Home Assistant hub ready for Wake. Press **Start** once and watch the **Log** tab.
When it's done, a notification in Home Assistant lists what it did and anything left for you.

## What it does

Each step checks first and only changes what's missing, so it's safe to run again.

1. **Wake Gateway, Wake Status Light and Music Assistant.** Installs each one, turns on
   *Start on boot* and *Watchdog*, and starts it. Plug the blink(1) light in before running.
   If Home Assistant isn't using port 80, Wake Gateway also sends `http://` addresses to `https://`.
2. **Wake attention switch** (`input_boolean.wake_attention`).
3. **Daily backups** on the hub, keeping the last 7, with an **encryption key** so they can be
   restored. The key is in the "Wake Setup finished" notification (never in the log), and Wake
   shows it again in Settings › Backups. Save it somewhere safe.
4. **Hub name.** Renames the hub so it's at `wake.local` (change it in the options).
5. **Music Assistant** is connected to Home Assistant for you, and its page is opened on your
   home network (port 8095) so you can connect Spotify, Apple Music and others from the Wake app
   (Settings › Music). Anyone on your Wi-Fi can reach that page; turn this step off if you'd rather not.
6. **Wake chime.** Puts a short chime in Home Assistant's media folder (`wake/chime.mp3`). Wake plays
   it when you tap **Test** on a speaker.
7. **Checks Wake Gateway's connection.** It says whether Home Assistant trusts the gateway, and
   whether an old `http:` section should be removed from `configuration.yaml`. It changes nothing.

Turn any step off in the **Configuration** tab.

## What it doesn't touch

Wake Setup never edits `configuration.yaml` or restarts Home Assistant. Since 2026.8, Home Assistant
keeps its HTTP settings in **Settings › System › Network**, and Wake Gateway works with them as they
are. For the best setup, turn on **Trust X-Forwarded-For** there and add `172.30.32.0/23` to
**Trusted proxies**: Home Assistant then sees each device's own address.

## What it can't do for you

- Keep a backup copy off the hub (Home Assistant Cloud or a network drive).
- Sign in to your music services (Wake opens Music Assistant's page for you in Settings › Music).
- Reserve the hub's address in your router (Wake finds the hub by name, so this is optional).
