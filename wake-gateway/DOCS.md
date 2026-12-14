# Wake Gateway

Wake's secure front door. With it installed, people open Wake at **https://your-hub/**
(for example `https://wake.local` or `https://192.168.1.20`), and that's the only
way into the hub from a browser.

## What it protects against

| Risk | What the gateway does |
|---|---|
| Someone on the Wi-Fi reading passwords or tokens | HTTPS only, with TLS 1.2 and 1.3 and modern ciphers. `http://` is redirected to `https://`. |
| Password guessing | At most 10 sign-in tries a minute from one device (a burst of 6), and 60 a minute for the whole hub. Home Assistant also blocks a device after 5 wrong passwords (setting below). |
| Floods that tie up the hub | Limits on requests per second, open connections per device and in total, request size, and slow requests ("slowloris"). Too-fast requests get a polite "wait a minute" (429). |
| Faking who you are to dodge a block | The gateway sets the visitor's address itself and ignores any address the visitor sends. |
| Malicious pages or scripts | A strict Content-Security-Policy: Wake only runs its own code, can't be put inside another site (clickjacking), and sends no referrer. |
| Home Assistant's own screens | Not reachable through the gateway. Only Wake, the API and the sign-in calls are passed through. |

## Install

1. Copy the `wake-gateway` folder to the hub's `/addons/` folder (using the Samba or SSH add-on).
   You should end up with `/addons/wake-gateway/config.yaml`.
2. In Home Assistant: **Settings → Add-ons → Add-on store → ⋮ → Check for updates**.
   **Wake Gateway** appears under *Local add-ons*. Install it.
3. Add the settings below to `configuration.yaml`, check the configuration, and restart Home Assistant.
4. Start Wake Gateway and turn on **Start on boot** and **Watchdog**.
5. Open `https://<your hub's address>/`.

### Required: Home Assistant settings

Add this to `configuration.yaml` (merge it with any `http:` you already have):

```yaml
http:
  use_x_forwarded_for: true
  trusted_proxies:
    - 172.30.32.0/23        # the add-on network: only the Wake Gateway can say who the visitor is
  ip_ban_enabled: true
  login_attempts_threshold: 5
```

Two-step sign-in (Wake → Settings → Security) works without extra settings. If your
`configuration.yaml` lists `auth_mfa_modules`, make sure `- type: totp` is one of them.

> **Important:** `use_x_forwarded_for` and `trusted_proxies` must both be set. Without them,
> Home Assistant sees every visitor as the gateway, and five wrong passwords from anyone
> would block the gateway itself, so nobody could sign in.

If a device does get blocked, the owner removes its line from `ip_bans.yaml` in the
config folder and restarts Home Assistant.

## Certificates

- **No setup:** on first start the gateway makes a private certificate for this hub
  (valid for `wake.local`, `homeassistant.local` and the hub's addresses). Browsers warn
  once; choose to trust it. The Wake iPhone app needs to trust it too (see below).
- **No warnings:** put a real certificate in `/ssl` (the Let's Encrypt or DuckDNS add-on does
  this) and set `certfile` and `keyfile` in the add-on's options. Then turn on `hsts`,
  which tells browsers to only ever use HTTPS for this address.

Options:

| Option | Default | What it does |
|---|---|---|
| `certfile`, `keyfile` | `fullchain.pem`, `privkey.pem` | Your certificate in `/ssl`. If they don't exist, the private certificate is used. |
| `hostnames` | empty | Extra names or IP addresses to include in the private certificate. |
| `hsts` | `false` | Only turn on with a real certificate. With a private one it would stop browsers from letting you trust it. |

## Keep the hub off the internet

- **Don't forward port 8123** on your router. Home Assistant's own screens stay on the home network.
- For access away from home, use a private tunnel (Tailscale, or Cloudflare Tunnel pointed at
  the gateway on port 443) rather than opening ports. Wake cloud access is planned.

## Advanced: close port 8123 on the home network too

Home Assistant still answers on port 8123 for setup and support. To allow only the gateway,
add `server_host` under `http:`. Test it first, and keep a way in (SSH) in case you need to undo it:

```yaml
http:
  server_host:
    - 127.0.0.1
    - 172.30.32.1
```

## The Wake iPhone app

Point the app at `https://<your hub>/` instead of port 8123. With the private certificate,
the app must trust this hub's certificate (certificate pinning is planned for the app).
