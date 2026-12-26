## 1.5.0
- Wake website 4.8.0, wall screens:
  - **Touch after turning the screen:** if taps land in the wrong place after switching to portrait, the screen asks you to touch a dot. One tap shows how far off touch is; the Pi corrects it and remembers it for that way up. "Line up touch" is also on the screen's settings page.
  - **No more address at the bottom of the screen** when tapping buttons and links.
  - **This screen** (the gear on a wall screen) is now a full settings page: connection, the hub, Home Assistant, Wake Gateway, Wake and Wake Screen versions, the device, system, browser, display, temperature, memory, storage and uptime; Wi-Fi (see and change the network); appearance, brightness, orientation and full screen; **Check for updates** and the **time updates install** every day; **Restart Wake**, **Restart screen**, sign out, and **Reset this screen** (back to the setup code).
  - The setup code page has a **Wi-Fi** button on a Pi.
  - **Settings › Screens** shows whether each screen is online, its versions, device, display, Wi-Fi and IP address, its update time, and **Check for updates** and **Restart** buttons. Screens reset on the screen are removed here by themselves.
- New gateway address `/wake-version` (the gateway's version, for the screen's settings page).
- Wake Screen 1.5.0 (the Pi's software, updates by itself): touch correction, screen details, updates on demand, restart, Wi-Fi from the settings page.

## 1.4.0
- Wake website 4.7.0, a finished feel for wall screens:
  - **One calm look for every wait:** starting up, reconnecting, the hub restarting or updating, and the screen's own start page all show the Wake drop gently breathing, with one clear line of what's happening. No more blank pages or spinners.
  - **Short blips stay out of the way:** a small "Reconnecting…" pill shows first. Only if it lasts does the full view appear, and it says "Reconnecting to the hub…" for the first minute (the usual case during an update) before "Can't reach the hub". Wake carries on by itself when the hub is back.
  - **During an update** Wake says "Wake is updating" and opens again by itself, instead of an error.
  - **Landscape or portrait:** each screen has an Orientation setting (Landscape / Portrait, and Upside down) in its own menu and in Settings › Screens. The Pi turns the picture and the touch with it.
  - **Bottom bar:** on wall screens, cards scrolling behind the bottom bar fade out instead of looking cut off.
- Wake Screen (the Pi's software): turns the screen, keeps the start page in the same look, and keeps itself up to date. Run the setup line on the Pi once more to get this.

## 1.3.4
- Wake website 4.6.4, look and spacing:
  - **Wall screens:** a bigger bottom bar (bigger buttons, icons and labels) and a bigger date and top buttons, for reading across the room and tapping with a finger.
  - The date at the top is a little larger everywhere.
  - **Light mode:** the light screen's effect chips have a proper background (they looked like plain text), the warm-to-cool line has an edge on the white panel, and the brightness bar uses more of a tall screen.

## 1.3.3
- Wake website 4.6.3:
  - **Light screen:** a long list of effects is now one row you can swipe through (the one that's on comes first), with **All N** to search them all; it no longer pushes the page off the screen or squashes the brightness bar. More room at the top, and bigger back and settings buttons on tablets and wall screens.
  - **Signing in only to set up a screen** (from its code) no longer keeps your phone signed in: "Keep me signed in" starts off, and the phone signs out again once the screen is set up.
  - A browser that signs out no longer shows "Can't reach the hub" afterwards.

## 1.3.2
- Wake website 4.6.2, wall screens:
  - **Removing a screen** takes it straight back to its setup code, without "Can't reach the hub" or a loading page first: when the connection drops, Wake asks the hub at once whether the sign-in still works.
  - **"Set up with a code instead"** on the password sign-in page goes back to the QR code.
  - After setting up, the screen starts afresh, so nothing from before is left running.

## 1.3.1
- Wake website 4.6.1:
  - **A removed screen goes back to its setup code** ("This screen was removed in Settings. Scan the code to set it up again.") instead of saying it can't reach the hub. Anyone whose sign-in is removed goes back to signing in.
  - **"No Wi-Fi"** when the device itself has no network, instead of blaming the hub.
  - A wall screen that loses the hub for 20 seconds hands over to its own start page on the Pi, which works without the hub (see Wake Screen).
- **Wake Screen** (on the Pi; run its installer again):
  - The start page now comes from the screen's helper, so it always works: "Looking for your hub", "The hub is starting up", "Can't reach the hub" (with the Wi-Fi it's on), and **No Wi-Fi with a Wi-Fi picker** to join a network from the screen.
  - The helper checks the hub itself, so Chromium can no longer block the check.

## 1.3.0
- Wake website 4.6.0: wall screens are managed like the rest of the home.
  - **Settings › Screens:** every wall screen, with its name, room, brightness, Light / Dark, and Remove.
  - **Each screen's brightness and Light / Dark live in Home Assistant** (two helpers in the screen's room, hidden from device lists), so the Wake app, this site and routines (like "dim the screens at night") can change them, and the screen follows straight away. Its own menu changes them too.
  - **No more "account":** a screen just signs itself in. Screens no longer show up in People or in the Security page's count of people.
  - The setup code on a screen says it can be scanned with the Wake app.

## 1.2.1
- Wall screens: Wake opens in a window by default, and the screen menu (the gear) has Light / Dark / Auto, brightness, full screen and Wake Settings for owners. (These were added after 1.2.0 shipped, so 1.2.0 hubs didn't get them.)

## 1.2.0
- Wake website 4.5.0: wall screens, and light controls like the iPhone app.
  - **Wall screens** (a Raspberry Pi with a touchscreen, opened as `https://<hub>/?screen=1`; see `wake-screen/`):
    - **Set up by QR code:** the screen shows a code; scan it with a phone signed in as an owner or admin, pick the room, and the screen signs in by itself. Each screen gets its own account: not an admin, and only usable at home. Delete it in Settings › People to remove the screen.
    - **Screen mode:** no Settings, + menu or setup chips; the screen's room shows first on Home.
    - **Smoother scrolling:** no frosted-glass blur on screens (it made a Pi stutter), no text selection or pinch zoom.
    - **Screen menu** (the gear): Light / Dark / Auto, brightness, full screen on or off, Wake Settings, and Sign out.
      - Brightness sets the screen's own backlight or monitor brightness through the Pi's helper where the screen allows it; otherwise Wake dims the picture.
      - Settings and the + menu stay available when an owner or admin is signed in on the screen; a screen's own account gets everyday controls only.
  - **Can't reach the hub:** if the connection drops for more than a few seconds, Wake says so and carries on by itself when the hub is back. A wall screen with the hub off at start-up tries again by itself.
  - **Live updates:** tiles and controls change as soon as anything changes at home, from a phone, a wall switch or a routine.
  - **Touch:** a finger that moves over a tile scrolls the page; it no longer switches the tile or opens it.
  - **Light screen, like the iPhone app:** an ON pill, a tall bar that fills with the light's colour (drag it), Color and White along the bottom with the eight colour circles, Hue, Saturation, warm-to-cool, and effects as chips. Switches get the same clean screen with just the pill. The gear opens Show on Home, Shows in Wake as, more settings and History.
  - A light comes on in its last colour straight away.
- Gateway:
  - **Screen setup drop box** (`/wake-pair/`, with nginx's njs module): holds a screen's sign-in, locked with a key that only the QR code and the phone have, for 10 minutes at most, in memory only. Only a signed-in phone can leave one; the screen can pick it up once.
  - **`/wake-ping`** tells a screen's start page whether the hub is up, without any sign-in.
  - The page may also reach `http://127.0.0.1:8765`, a wall screen's own brightness helper (only exists on that screen).

## 1.1.6
- Wake website 4.4.5: a simpler Settings, search everything, and icons.
  - **Settings looks like iPhone Settings:**
    - your home at the top
    - one search box
    - anything that needs you (updates, repairs)
    - short lists with coloured icons: Home, Devices, Automations and Hub
    - everything else folded under **More**
  - **Search:**
    - finds pages and the settings inside them, like "time zone", "backup key", "two-step" or "debug logging"
    - also finds your devices, rooms, integrations, people, automations and scenes
    - works from Settings home and from the sidebar on wider screens
  - **Device icons:** devices get their own shape.
    - Media: Apple TV, HomePod, Sonos speakers, soundbars (Arc, Beam, Ray), subwoofers, portable speakers (Move, Roam), streaming sticks, smart speakers, receivers and TVs
    - Lights: light strips, lamps and pendants
    - Sensors: motion, door, leak, smoke and battery
    - Hardware: bridges, routers, phones, doorbells and more
    - They show in the app's tiles, Settings › Devices, device pages and search.
  - **Brand logos:**
    - Integrations, Add a device and device firmware updates show the brand's logo, from Home Assistant's brand images (the same ones Home Assistant shows).
    - If they can't load, Wake shows its own icon.

## 1.1.5
- Wake website 4.4.4: Settings › Integrations now has the settings Home Assistant has there.
  - **The list:**
    - a search box
    - a **Needs a look** section for connections with a problem
    - a **Turned off** badge
    - an **Ignored** section with **Stop ignoring**
  - **Each integration's page:**
    - whether it **runs on your hub or uses the internet**, and a warning for **custom integrations**
    - its **problems** (from Repairs and the log)
    - a **Troubleshooting** box with **debug logging** (turning it off downloads what it recorded) and **Report a problem**
  - **Each connection:**
    - **Configure** (options), or **Try again** / **Turn on** when that's what it needs
    - a ⋯ menu with: Configure, Set up again, Rename, Reload, Download diagnostics
    - **Turn on new entities** and **Check for changes** (Home Assistant's system options)
    - **Turn off** (keeps everything) and Remove
  - **Sub-entries** (items inside a connection, like each assistant in OpenAI) are listed under it, with Add, Change and Remove.

## 1.1.4
- Wake website 4.4.3: a clearer Updates page (Settings › Updates).
  - At the top: "3 updates available" and what they are, or "Everything is up to date" and when it last checked.
  - **One card per update:**
    - an "Update available" tag, your version → the new one, and a short summary
    - **What's new** shows the release notes before you install. For add-ons like Wake, it shows only what changed since your version.
    - **Back up first** (on for Home Assistant and Wake), **Show log**, and **Skip this version**
  - **While installing:** the card shows "Updating" and a progress bar. If an update fails, the card keeps the reason with a Show log button.
  - **Update all** runs in a safe order: devices, then add-ons, then Home Assistant, with Wake last.
  - **Skipped** versions can be undone. Everything current is listed under **Up to date**.
  - **Update history** shows what was updated in the last 30 days, and from which version.
  - Home's chip now says "3 updates available".

## 1.1.3
- Wake website 4.4.2: no more double speakers.
  - Music Assistant makes its own player for each speaker, next to the one from the speaker's brand (Sonos, Google Cast, AirPlay…). So if your home has Music Assistant, only its players show under Music.
  - TVs still show under Video.
  - To bring back a left-out speaker, open its settings: "Shows in Wake as" says "Not shown: Music Assistant has this speaker", and you can pick Music there.

## 1.1.2
- Wake website 4.4.1. These fixes were meant to ship in 1.1.1, but GitHub merged it a moment too early and left them out:
  - The bottom bar is tidier: closed tabs are evenly spaced, the open tab's name always fits inside its pill, and on small phones it shows only the icon.
  - Settings › Add-ons:
    - Update buttons sit right on each add-on, with "Update all" and "Check for updates".
    - Updates no longer give up after 10 seconds.
    - Updating Wake Gateway itself waits for Wake to restart, then reloads the page.
  - Settings › Updates has a "Check for updates" button.

## 1.1.1
- Wake website 4.4: looks like the iPhone app.
  - DM Sans font (bundled, so it works with no internet).
  - The Wake Glow background.
  - The outline Wake logo.
  - Home shows your home's name with a short line like "Good evening. 3 lights are on."
  - Scenes sit in a row of small cards, and devices are app-style tiles.
  - The app's bottom bar: Music, Home / Rooms / Devices / Scenes (the open one shows its name), and + for Add Device, New Routine, New Room and Pin to Home.
  - The date sits at the top, with Activity (the last day at home) and Settings buttons.
  - There's no sidebar outside Settings, on any screen size.

## 1.1.0
- Works without changing any Home Assistant settings. Once a minute it checks whether Home Assistant trusts the gateway: if yes, Home Assistant sees each device's own address; if not, the gateway sends no address so every request is still accepted. You no longer see "The hub is turning Wake away".
- Finds Home Assistant's real port (8123, or 80 on hubs set up since 2026.8).
- Port 80 is off by default, so the gateway starts on new hubs. Wake Setup turns it on when it's free.
- The private certificate now includes the hub's IP address, and is remade if the address changes.
- Fewer connections at once, to stay under the hub's open-file limit (no more worker_connections warning).
- Wake website 4.3: Settings › Backups shows automatic backups and their encryption key (turn on, show, copy), and Home shows an "Updates ready" chip.

## 1.0.3
- Wake website 4.2: opened from the hub, Wake never asks for an address.
