// Add device: things found nearby, Zigbee pairing, and every brand Home Assistant supports.

import { h, clear, icon, sheet, toast, field, setError } from "../ui.js?v=4.4.5";
import { loadIntegrations, discovered, humanize, POPULAR } from "../store.js?v=4.4.5";
import { openFlow, roomPicker } from "../flow.js?v=4.4.5";
import { loadAll } from "../data.js?v=4.4.5";
import { deviceIconName, deviceIconFor, brandIcon } from "../icons.js?v=4.4.5";

export async function addDevice(ctx) {
  const { hub } = ctx;
  const [ints, found, entries] = await Promise.all([
    loadIntegrations(hub), discovered(hub), hub.ws("config_entries/get", {}).catch(() => []),
  ]);
  const nameOf = (d) => ints.find((i) => i.domain === d)?.name || humanize(d);
  const has = (d) => entries.some((e) => e.domain === d);
  const start = (domain, name) => openFlow(hub, { handler: domain, name, onDone: ctx.refresh });

  // ----- found nearby (refreshes while this page is open) -----
  const foundBox = h("div", { class: "list" });
  const drawFound = (list) => clear(foundBox, list.length
    ? list.map((f) => h("div", { class: "row" },
      h("div", { class: "row-main" },
        h("div", { class: "row-title" }, f.context?.title_placeholders?.name || nameOf(f.handler)),
        h("div", { class: "row-sub" }, nameOf(f.handler))),
      h("button", { class: "btn small", onclick: () => openFlow(hub, { flowId: f.flow_id, name: nameOf(f.handler), onDone: ctx.refresh }) }, "Set up")))
    : h("p", { class: "muted pad" }, "Nothing new right now. Wake keeps looking while this page is open. Most Wi-Fi devices show up here once they're on your network."));
  drawFound(found);
  const timer = setInterval(async () => {
    if (!document.body.contains(foundBox)) return clearInterval(timer);
    try { drawFound(await discovered(hub)); } catch (_) { /* keep last list */ }
  }, 8000);
  ctx.onLeave(() => clearInterval(timer));

  // ----- pairing radios -----
  const zigbee = has("zha") ? "zha" : has("mqtt") ? "z2m" : null;
  const radios = [
    {
      title: "Zigbee", ic: "radar",
      text: zigbee ? "Switches, sensors and bulbs that pair with a button press." : "Plug a Zigbee USB stick into the hub to pair Zigbee devices.",
      action: zigbee
        ? h("button", { class: "btn small", onclick: () => pairZigbee(hub, zigbee, ctx) }, "Start pairing")
        : h("button", { class: "btn small ghost", onclick: () => start("zha", "Zigbee") }, "Set up Zigbee"),
    },
    {
      title: "Z-Wave", ic: "radar",
      text: has("zwave_js") ? "Locks, switches and sensors that pair with a button press." : "Needs a Z-Wave USB stick on the hub.",
      action: has("zwave_js")
        ? h("button", { class: "btn small", onclick: () => pairZwave(hub, entries.find((e) => e.domain === "zwave_js").entry_id, ctx) }, "Start pairing")
        : h("button", { class: "btn small ghost", onclick: () => start("zwave_js", "Z-Wave") }, "Set up Z-Wave"),
    },
    {
      title: "Matter", ic: "wifi",
      text: "Matter devices pair from a phone with the code on the box. This comes with the Wake iPhone app.",
      action: null,
    },
  ];

  // ----- search every brand -----
  const q = h("input", { type: "search", placeholder: "Search brands, like Shelly or Sonos", "aria-label": "Search brands" });
  const results = h("div", { class: "list" });
  const drawResults = () => {
    const term = q.value.trim().toLowerCase();
    if (!term) return clear(results);
    const hits = ints.filter((i) => `${i.name} ${i.domain} ${i.keywords || ""}`.toLowerCase().includes(term)).slice(0, 12);
    clear(results, hits.length
      ? hits.map((i) => h("button", { class: "row-btn", onclick: () => (i.standards ? brandHelp(i, has) : start(i.domain, i.name)) },
        h("span", {}, i.name), has(i.domain) ? h("span", { class: "badge" }, "Connected") : null, icon("chevron", 18)))
      : h("p", { class: "muted pad" }, `No brands match “${q.value}”. Wake supports what Home Assistant supports; check the spelling or try the company name.`));
  };
  q.addEventListener("input", drawResults);

  return [
    h("header", { class: "page-head" }, h("div", {}, h("h1", {}, "Add device"),
      h("p", { class: "muted" }, "Pick something Wake found, pair a switch, or search for a brand."))),

    h("section", { class: "card accent" },
      h("div", { class: "card-head" }, h("h2", {}, icon("radar", 20), "Found nearby")), foundBox),

    h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, icon("bulb", 20), "Pair a switch or sensor")),
      h("div", { class: "list" }, radios.map((r) => h("div", { class: "row" },
        h("div", { class: "row-main" }, h("div", { class: "row-title" }, r.title), h("div", { class: "row-sub" }, r.text)),
        r.action)))),

    h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, icon("search", 20), "Add by brand")),
      h("div", { class: "search" }, icon("search", 18), q),
      results,
      h("p", { class: "eyebrow pad-top" }, "Popular"),
      h("div", { class: "brand-grid" }, POPULAR.map((p) => h("button", { class: "brand", onclick: () => start(p.domain, p.name) },
        brandIcon(p.domain, { size: 36 }),
        h("span", { class: "brand-name" }, p.name), h("span", { class: "brand-note" }, p.note),
        has(p.domain) ? h("span", { class: "badge" }, "Connected") : null)))),
  ];
}

const STANDARD_HELP = {
  matter: ["Matter", "Pairs from a phone using the code on the device or in the maker's app. This is coming in the Wake iPhone app. For now, use the Home Assistant app on your phone: Settings → Devices → Add device."],
  zwave: ["Z-Wave", "Needs a Z-Wave USB stick on the hub. Pair it from the Z-Wave section on Add device."],
  zigbee: ["Zigbee", "Pair it with Start pairing under Zigbee on Add device."],
  homekit: ["HomeKit", "If it isn't in Apple Home, the hub usually finds it by itself and it shows under Found nearby. If it is in Apple Home, remove it there first."],
};

function brandHelp(item, has) {
  const s = sheet(`Add ${item.brand}`);
  s.body.append(
    h("p", {}, `${item.brand} makes devices that connect in different ways. Check the box or the maker's app to see which one yours uses:`),
    h("div", { class: "list" }, item.standards.map((k) => STANDARD_HELP[k] && h("div", { class: "row" },
      h("div", { class: "row-main" }, h("div", { class: "row-title" }, STANDARD_HELP[k][0]),
        h("div", { class: "row-sub" }, STANDARD_HELP[k][1]))))),
    h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: () => s.close() }, "OK")));
}


// Z-Wave: start inclusion, answer the security questions, then pick a room.
async function pairZwave(hub, entryId, ctx) {
  const added = [];
  let unsubs = [];
  let running = false;
  const s = sheet("Pair a Z-Wave device", {
    onClose: async () => {
      if (running) hub.ws("zwave_js/stop_inclusion", { entry_id: entryId }).catch(() => {});
      for (const u of unsubs) { try { await u(); } catch (_) { /* already closed */ } }
      if (added.length) ctx.refresh();
    },
  });
  const ring = h("div", { class: "ring", style: { "--p": "1" } }, h("span", { class: "ring-n" }, icon("radar", 28)));
  const status = h("p", { class: "center" }, "Starting…");
  const ask = h("div", {});
  const list = h("div", { class: "list" });
  clear(s.body, ring, status, ask, list, h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: () => s.close() }, "Done")));

  let areas = [];
  try { areas = await hub.ws("config/area_registry/list"); } catch (_) { /* no rooms */ }

  const onEvent = async (ev) => {
    switch (ev.event) {
      case "inclusion started":
        running = true;
        status.textContent = "Wake is listening. Put the device in pairing mode: usually press its button 3 times, or follow its manual.";
        break;
      case "node found":
        status.textContent = "Found it. Setting it up…";
        break;
      case "grant security classes":
        // Give the device the secure connection it asks for.
        await hub.ws("zwave_js/grant_security_classes", { entry_id: entryId,
          security_classes: ev.requested_grant?.securityClasses || [], client_side_auth: false }).catch((e) => toast(e.message, "error"));
        break;
      case "validation dsk entry": {
        const pin = h("input", { type: "text", inputmode: "numeric", maxlength: 5, autocomplete: "off" });
        const f = field("Device PIN", pin, `The 5 underlined digits on the device's label or QR sticker (it starts …${ev.dsk || ""}).`);
        const ok = h("button", { class: "btn primary", type: "submit" }, "Continue");
        const form = h("form", { novalidate: true }, f, h("div", { class: "actions" }, ok));
        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          if (!/^\d{5}$/.test(pin.value.trim())) { pin.focus(); return setError(f, "Enter the 5 digits"); }
          ok.disabled = true;
          try { await hub.ws("zwave_js/validate_dsk_and_enter_pin", { entry_id: entryId, pin: pin.value.trim() }); clear(ask); status.textContent = "Checking the PIN…"; }
          catch (err) { ok.disabled = false; setError(f, err.message); }
        });
        status.textContent = "This device uses a secure connection.";
        clear(ask, form);
        pin.focus();
        break;
      }
      case "inclusion failed":
        running = false;
        ring.classList.add("stopped");
        clear(ask);
        status.textContent = "Pairing didn't finish. Move the device closer to the hub, reset it, and try again.";
        break;
      case "inclusion stopped":
        running = false;
        ring.classList.add("stopped");
        if (!added.length) status.textContent = "Pairing stopped.";
        break;
      case "interview completed":
        status.textContent = "Done. Pick a room for it below.";
        break;
      default:
        break;
    }
  };

  try {
    unsubs.push(await hub.subscribeEvents("device_registry_updated", async (ev) => {
      if (ev.data?.action !== "create") return;
      const d = (await hub.ws("config/device_registry/list")).find((x) => x.id === ev.data.device_id);
      if (!d || added.includes(d.id)) return;
      added.push(d.id);
      let ents = await hub.ws("config/entity_registry/list").catch(() => []);
      if (!ents.some((x) => x.device_id === d.id)) { await new Promise((r) => setTimeout(r, 3000)); ents = await hub.ws("config/entity_registry/list").catch(() => []); }
      list.append(roomPicker(hub, d, areas, ents, await loadAll(hub).catch(() => null)));
      toast(`Paired ${d.name_by_user || d.name || "a new device"}`);
    }));
    unsubs.push(await hub.subscribe("zwave_js/add_node", { entry_id: entryId, inclusion_strategy: 0 }, onEvent));
  } catch (e) {
    clear(s.body, h("div", { class: "banner error" }, icon("alert", 18), h("span", {}, `Couldn't start pairing: ${e.message}`)));
  }
}

async function pairZigbee(hub, mode, ctx) {
  const seconds = 60;
  let left = seconds;
  let unsubs = [];
  let tick = null;
  const added = [];
  const s = sheet("Pair a Zigbee device", {
    onClose: async () => {
      clearInterval(tick);
      for (const u of unsubs) { try { await u(); } catch (_) { /* already closed */ } }
      if (mode === "z2m" && left > 0) {
        hub.callService("mqtt", "publish", { topic: "zigbee2mqtt/bridge/request/permit_join", payload: JSON.stringify({ time: 0 }) }).catch(() => {});
      }
      if (added.length) ctx.refresh();
    },
  });

  const count = h("span", { class: "ring-n" }, String(left));
  const ring = h("div", { class: "ring", style: { "--p": "1" } }, count);
  const status = h("p", { class: "center" }, "Wake is listening. Now put your device in pairing mode. Usually you hold its button until the light blinks.");
  const list = h("div", { class: "list" });
  const again = h("button", { class: "btn ghost", hidden: true, onclick: () => { s.close(); pairZigbee(hub, mode, ctx); } }, "Pair another");
  clear(s.body, ring, status, list, h("div", { class: "actions" }, again, h("button", { class: "btn primary", onclick: () => s.close() }, "Done")));

  let areas = [];
  try { areas = await hub.ws("config/area_registry/list"); } catch (_) { /* no rooms */ }

  try {
    unsubs.push(await hub.subscribeEvents("device_registry_updated", async (ev) => {
      if (ev.data?.action !== "create") return;
      const devs = await hub.ws("config/device_registry/list");
      const d = devs.find((x) => x.id === ev.data.device_id);
      if (!d || added.includes(d.id)) return;
      added.push(d.id);
      status.textContent = `Found ${added.length} ${added.length === 1 ? "device" : "devices"}. Pick a room, or pair another.`;
      const getEntities = () => hub.ws("config/entity_registry/list").catch(() => []);
      let ents = await getEntities();
      if (!ents.some((x) => x.device_id === d.id)) {
        await new Promise((r) => setTimeout(r, 3000));
        ents = await getEntities();
      }
      const data = await loadAll(hub).catch(() => null);
      list.append(roomPicker(hub, d, areas, ents, data));
      toast(`Paired ${d.name_by_user || d.name || "a new device"}`);
    }));
    if (mode === "zha") {
      unsubs.push(await hub.subscribe("zha/devices/permit", { duration: seconds }, () => {}));
    } else {
      await hub.callService("mqtt", "publish", {
        topic: "zigbee2mqtt/bridge/request/permit_join",
        payload: JSON.stringify({ time: seconds }),
      });
    }
  } catch (e) {
    clear(s.body, h("div", { class: "banner error" }, icon("alert", 18), h("span", {}, `Couldn't start pairing: ${e.message}`)));
    return;
  }

  tick = setInterval(() => {
    left -= 1;
    count.textContent = String(Math.max(left, 0));
    ring.style.setProperty("--p", String(Math.max(left, 0) / seconds));
    if (left <= 0) {
      clearInterval(tick);
      ring.classList.add("stopped");
      status.textContent = added.length ? "Pairing finished." : "Nothing paired. Make sure the device is close to the hub and in pairing mode, then try again.";
      again.hidden = false;
      again.textContent = added.length ? "Pair another" : "Try again";
    }
  }, 1000);
}

