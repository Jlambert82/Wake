# Wake add-ons

Add this repository to Home Assistant once, and the Wake add-ons install like any other:

1. Settings › Add-ons › **Add-on store** › ⋮ › **Repositories**.
2. Paste `https://github.com/Jlambert82/Wake` and press **Add**.
3. Install **Wake Setup** and press **Start**. It installs and sets up the rest.

| Folder | Add-on | What it does |
|---|---|---|
| `wake-hub-setup` | Wake Setup | Gets a new hub ready for Wake in one run |
| `wake-gateway` | Wake Gateway | Serves the Wake web app over HTTPS and guards Home Assistant |
| `wake-status` | Wake Status Light | Drives the blink(1) status light (add this folder when it's ready) |

The Wake website lives inside the gateway, in `wake-gateway/www`. Don't add a separate website
folder at the top level: Home Assistant treats every top-level folder with a `config.yaml` as an add-on.

## Changing an add-on

Raise its `version` in its `config.yaml` every time you change it, or hubs won't see the update.

## Testing Wake Setup without a hub

```
pip install aiohttp
mkdir -p /tmp/wake-test && cd /tmp/wake-test && python3 /path/to/tests/run_test.py
```
