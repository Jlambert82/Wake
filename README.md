# Wake add-ons

Add this repository to Home Assistant once, and the Wake add-ons install like any other:

1. Settings › Add-ons › **Add-on store** › ⋮ › **Repositories**.
2. Paste this repository's GitHub link and press **Add**.
3. Install **Wake Setup** and press **Start**. It installs and sets up the rest.

| Add-on | What it does |
|---|---|
| Wake Setup | Gets a new hub ready for Wake in one run |
| Wake Gateway | Serves the Wake web app over HTTPS and guards Home Assistant |
| Wake Status Light | Drives the blink(1) status light on the front of the hub |

## Before you publish

- Put your `wake-gateway` and `wake-status` folders in this repository, next to `wake-setup`.
- Replace `YOUR-GITHUB-NAME` in `repository.yaml` and `wake-setup/config.yaml`.
- Every time you change an add-on, raise its `version` so hubs see the update.
