## 1.2.0
- Opens Music Assistant's page on your home network (port 8095), so music services like Spotify and Apple Music can be connected from the Wake app (Settings › Music). Turn off with "Open Music Assistant's page on your network".
- Puts a short Wake chime in Home Assistant's media folder. The Wake app plays it when you tap Test on a speaker, so you can tell which speaker is which.
- Needs access to the media folder for that one file.

## 1.1.0
- No longer edits configuration.yaml or restarts Home Assistant. Since 2026.8 Home Assistant keeps its HTTP settings in Settings › System › Network, and Wake Gateway 1.1.0 works with them as they are. Wake Setup now only checks whether Home Assistant trusts the gateway, and says if an old http: section should be removed.
- Turns on Wake Gateway's http:// to https:// redirect only when Home Assistant isn't using port 80 (new hubs use it).
- Daily backups now get an encryption key, so they can be restored. The key is in the "Wake Setup finished" notification, never in the log.
- Only needs to read the config folder now.

## 1.0.1
- Fixes waiting forever at "Waiting for Home Assistant…": the add-on now gets its Supervisor key, and says why it is waiting every 30 seconds.

## 1.0.0
- First version: http settings, Wake Gateway, Wake Status Light, Music Assistant, Wake attention switch, daily backups, hub name.
