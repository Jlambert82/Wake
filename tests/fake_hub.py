"""A pretend Supervisor + Home Assistant, just enough to run Wake Setup end to end."""
import json
from aiohttp import web

state = {
    "hostname": "homeassistant",
    "repos": [{"source": "https://github.com/hassio-addons/repository"}],
    "addons": [
        {"name": "Wake Gateway", "slug": "abc123_wake_gateway", "installed": False},
        {"name": "Wake Status Light", "slug": "abc123_wake_status", "installed": False},
        {"name": "File editor", "slug": "core_configurator", "installed": True},
    ],
    "running": set(),
    "options": {},
    "entities": {},
    "backup": {"schedule": {"recurrence": "never"}, "retention": {"copies": None}, "create_backup": {"password": None}},
    "core_port": 8123,
    "trust": False,          # Home Assistant's "Trust X-Forwarded-For"
    "network": {},           # add-on ports, by slug
    "flows": [],
    "ma_entries": [],
    "calls": [],
}


def ok(data=None):
    return web.json_response({"result": "ok", "data": data or {}})


async def handle(request):
    path, method = request.path, request.method
    body = await request.json() if request.can_read_body else None
    state["calls"].append(f"{method} {path}")

    if path == "/ha/api/":          # Home Assistant itself, reached directly
        if request.headers.get("X-Forwarded-For") and not state["trust"]:
            return web.Response(status=400, text="400: Bad Request")
        return web.json_response({"message": "Unauthorized"}, status=401)
    if request.headers.get("Authorization") != "Bearer test":
        return web.json_response({"result": "error", "message": "unauthorized"}, status=401)
    if path == "/core/info":
        return ok({"version": "2026.12.0", "port": state["core_port"]})
    if path == "/core/api/":
        return web.json_response({"message": "API running."})
    if path.startswith("/core/api/states/"):
        e = state["entities"].get(path.rsplit("/", 1)[1])
        return web.json_response(e) if e else web.json_response({"message": "not found"}, status=404)
    if path == "/core/api/services/persistent_notification/create":
        state["notification"] = body
        return web.json_response([])
    if path.startswith("/core/api/config/config_entries/flow/"):
        flow_id = path.rsplit("/", 1)[1]
        state["flows"] = [f for f in state["flows"] if f["flow_id"] != flow_id]
        state["ma_entries"].append({"entry_id": "ma1"})
        return web.json_response({"type": "create_entry", "result": {"entry_id": "ma1"}})
    if path == "/store/reload":
        return ok()
    if path == "/store/repositories":
        if method == "POST":
            state["repos"].append({"source": body["repository"]})
            state["addons"].append({"name": "Music Assistant", "slug": "d5369777_music_assistant", "installed": False})
            return ok()
        return ok(state["repos"])
    if path == "/store/addons":
        return ok({"addons": state["addons"]})
    if path.startswith("/store/addons/") and path.endswith("/install"):
        slug = path.split("/")[3]
        for a in state["addons"]:
            if a["slug"] == slug:
                a["installed"] = True
        return ok()
    if path.startswith("/addons/") and path.endswith("/options"):
        slug = path.split("/")[2]
        if "network" in body:
            state["network"][slug] = body["network"]
        state["options"].setdefault(slug, {}).update({k: v for k, v in body.items() if k != "network"})
        return ok()
    if path.startswith("/addons/") and path.endswith("/info"):
        slug = path.split("/")[2]
        default = ({"443/tcp": 443, "80/tcp": None} if slug.endswith("wake_gateway")
                   else {"8095/tcp": None, "8097/tcp": 8097} if slug.endswith("music_assistant") else {})
        net = state["network"].get(slug, default)
        return ok({"state": "started" if slug in state["running"] else "stopped", "network": net})
    if path.startswith("/addons/") and path.endswith("/restart"):
        state.setdefault("addon_restarts", []).append(path.split("/")[2])
        return ok()
    if path.startswith("/addons/") and path.endswith("/start"):
        slug = path.split("/")[2]
        state["running"].add(slug)
        if slug.endswith("music_assistant"):     # its discovery appears in Home Assistant
            state["flows"].append({"flow_id": "f1", "handler": "music_assistant"})
        return ok()
    if path == "/host/info":
        return ok({"hostname": state["hostname"]})
    if path == "/host/options":
        state["hostname"] = body["hostname"]
        return ok()
    if path in ("/core/check", "/core/restart"):
        state["restarted"] = True      # Wake Setup must never do this any more
        return ok()
    return web.json_response({"result": "error", "message": f"unknown {path}"}, status=404)


async def websocket(request):
    ws = web.WebSocketResponse()
    await ws.prepare(request)
    await ws.send_json({"type": "auth_required"})
    auth = await ws.receive_json()
    await ws.send_json({"type": "auth_ok" if auth.get("access_token") == "test" else "auth_invalid"})
    async for msg in ws:
        m = json.loads(msg.data)
        t, result = m["type"], None
        state["calls"].append(f"WS {t}")
        if t == "input_boolean/create":
            state["entities"]["input_boolean.wake_attention"] = {"state": "off"}
            result = {"id": "wake_attention"}
        elif t == "backup/config/info":
            result = {"config": state["backup"]}
        elif t == "backup/agents/info":
            result = {"agents": [{"agent_id": "hassio.local"}, {"agent_id": "cloud.cloud"}]}
        elif t == "backup/config/update":
            for k in ("schedule", "retention", "create_backup", "automatic_backups_configured"):
                if k in m:
                    state["backup"][k] = m[k]
        elif t == "config_entries/get":
            result = state["ma_entries"]
        elif t == "config_entries/flow/progress":
            result = state["flows"]
        await ws.send_json({"id": m["id"], "type": "result", "success": True, "result": result})
    return ws


def app():
    a = web.Application()
    a.router.add_get("/core/websocket", websocket)
    a.router.add_route("*", "/{tail:.*}", handle)
    return a


if __name__ == "__main__":
    web.run_app(app(), port=8199, print=None)
