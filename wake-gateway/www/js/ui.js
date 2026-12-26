// Wake setup — small DOM helpers, icons, sheets and toasts.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "style" && typeof v === "object") {
      for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith("--")) el.style.setProperty(sk, sv);
        else el.style[sk] = sv;
      }
    }
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

// Outline icons drawn on a 24px grid (Tabler-style, MIT licensed shapes).
const PATHS = {
  // devices (4.4.5)
  appletv: "M4 9h16a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1zM8 18.5h8M17.5 12h.01",
  homepod: "M6 9c0-3 2.7-5 6-5s6 2 6 5v8c0 1.7-1.3 3-3 3H9c-1.7 0-3-1.3-3-3zM9.5 8h5",
  smartspeaker: "M4 11.5C4 9.6 7.6 8 12 8s8 1.6 8 3.5v3c0 1.9-3.6 3.5-8 3.5s-8-1.6-8-3.5zM4 11.5c0 1.9 3.6 3.5 8 3.5s8-1.6 8-3.5",
  soundbar: "M3 10h18a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1zM6 12h.01M10 12h.01M14 12h.01M18 12h.01",
  subwoofer: "M6 4h12a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM12 12h.01",
  portable: "M9 6V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6M7.5 6h9A2.5 2.5 0 0 1 19 8.5v10a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 18.5v-10A2.5 2.5 0 0 1 7.5 6zM15 14a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  streambox: "M5 10h10a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1a2 2 0 0 1 2-2zM17 12.5h4M7 12.5h.01",
  receiver: "M3 7h18v9H3zM8.5 11.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM12 10h6M12 13h6M5 16v2M19 16v2",
  lightstrip: "M3 16c3-6 6 2 9-4s6 2 9-4M5.5 12.5h.01M12 12h.01M18.5 8.5h.01",
  lamp: "M8 3h8l3 8H5zM12 11v8M8 21h8",
  pendant: "M12 2v6M5.5 15a6.5 6.5 0 0 1 13 0zM10 18a2 2 0 0 0 4 0",
  motion: "M12 12h.01M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8",
  drop: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z",
  smoke: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  battery: "M3 8h15a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM22 11v2M6 11v2M9.5 11v2",
  vacuum: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 6.5h.01M8 15h8",
  doorbell: "M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM14 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM13.5 16a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z",
  phone: "M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18.5h2",
  hub: "M4 14h16a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1zM12 14v-3.5M9 8.5a4.2 4.2 0 0 1 6 0M6.5 6a7.8 7.8 0 0 1 11 0M7 16.5h.01",
  router: "M3 14h18v5H3zM7 16.5h.01M10.5 16.5h.01M7 14V9M17 14V9",
  remote: "M9 2h6a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM13.5 7.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM10.5 13h.01M13.5 13h.01M10.5 16h.01M13.5 16h.01",
  washer: "M5 3h14v18H5zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM8 6h.01M11 6h2",
  fridge: "M6 2h12v20H6zM6 10h12M9 5v2M9 13v3",
  solar: "M3 18l3-10h12l3 10zM4.5 13h15M10 8l-1 10M14 8l1 10",
  charger: "M6 3h8v18H6zM4 21h12M14 8h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-2-2M10.5 8.5l-2 3.5h3l-2 3.5",
  sun: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  printer: "M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7z",
  computer: "M4 4h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 20h8M12 16v4",
  watch: "M9 2h6l1 4H8zM8 18h8l-1 4H9zM17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0z",
  home: "M5 12H3l9-9 9 9h-2M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7M9 21v-6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v6",
  // The app's bottom bar: house, rooms grid, plug, sparkle; and the clock for Activity
  tabhome: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  grid: "M5 3h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM16 3h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM5 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2zM16 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z",
  tabplug: "M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4",
  tabscenes: "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  note: "M9 18V5l12-2v13M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 13a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  plus: "M12 5v14M5 12h14",
  bulb: "M3 12h1m8-9v1m8 8h1M5.6 5.6l.7.7m12.1-.7-.7.7M9 16a5 5 0 1 1 6 0 3.5 3.5 0 0 0-1 3 2 2 0 0 1-4 0 3.5 3.5 0 0 0-1-3M9.7 17h4.6",
  door: "M14 12v.01M3 21h18M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16",
  users: "M9 7a4 4 0 1 0 8 0 4 4 0 0 0-8 0M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M16 3.13a4 4 0 0 1 0 7.75M21 21v-2a4 4 0 0 0-3-3.85",
  link: "M9 15l6-6M11 6l.46-.54a5 5 0 0 1 7.07 7.07L18 13M13 18l-.4.53a5.07 5.07 0 0 1-7.12 0 4.97 4.97 0 0 1 0-7.07L6 11",
  settings: "M10.33 4.32c.43-1.76 2.93-1.76 3.35 0a1.72 1.72 0 0 0 2.57 1.07c1.54-.94 3.31.83 2.37 2.37a1.72 1.72 0 0 0 1.07 2.57c1.76.43 1.76 2.93 0 3.35a1.72 1.72 0 0 0-1.07 2.57c.94 1.54-.83 3.31-2.37 2.37a1.72 1.72 0 0 0-2.57 1.07c-.43 1.76-2.93 1.76-3.35 0a1.72 1.72 0 0 0-2.57-1.07c-1.54.94-3.31-.83-2.37-2.37a1.72 1.72 0 0 0-1.07-2.57c-1.76-.43-1.76-2.93 0-3.35a1.72 1.72 0 0 0 1.07-2.57c-.94-1.54.83-3.31 2.37-2.37 1 .61 2.3.07 2.57-1.07M9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0",
  star: "M12 17.75l-6.17 3.24 1.18-6.87-5-4.86 6.9-1L12 2l3.08 6.26 6.9 1-5 4.86 1.18 6.87z",
  eyeoff: "M10.58 10.59a2 2 0 0 0 2.83 2.83M16.68 16.67A8.7 8.7 0 0 1 12 18c-3.6 0-6.6-2-9-6 1.27-2.12 2.71-3.68 4.32-4.68m2.86-1.14A9 9 0 0 1 12 6c3.6 0 6.6 2 9 6-.67 1.11-1.38 2.06-2.14 2.84M3 3l18 18",
  eye: "M10 12a2 2 0 1 0 4 0 2 2 0 0 0-4 0M21 12c-2.4 4-5.4 6-9 6s-6.6-2-9-6c2.4-4 5.4-6 9-6s6.6 2 9 6",
  chevron: "M9 6l6 6-6 6",
  x: "M18 6 6 18M6 6l12 12",
  check: "M5 12l5 5L20 7",
  search: "M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0M21 21l-6-6",
  wifi: "M12 18h.01M9.17 15.17a4 4 0 0 1 5.66 0M6.34 12.34a8 8 0 0 1 11.31 0M3.51 9.51a12 12 0 0 1 16.97 0",
  radar: "M21 12h-8a1 1 0 1 0-1 1v8a9 9 0 0 0 9-9M16 9a5 5 0 1 0-7 7M20.49 8.37A9 9 0 1 0 8.37 20.49",
  alert: "M12 9v4M10.36 3.6 2.25 17.13a1.9 1.9 0 0 0 1.62 2.87h16.26a1.9 1.9 0 0 0 1.62-2.87L13.64 3.6a1.9 1.9 0 0 0-3.28 0M12 16h.01",
  trash: "M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3",
  edit: "M4 20h4L18.5 9.5a2.83 2.83 0 0 0-4-4L4 16v4M13.5 6.5l4 4",
  music: "M3 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0M13 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0M9 17V4h10v13M9 8h10",
  layers: "M12 4 4 8l8 4 8-4-8-4M4 12l8 4 8-4M4 16l8 4 8-4",
  logout: "M14 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-2M9 12h12l-3-3m0 6 3-3",
  external: "M12 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6M11 13l9-9M15 4h5v5",
  key: "M16.56 3.44a5 5 0 0 0-7.07 0 5 5 0 0 0-1.06 5.5L3 14.37V18h3.63v-2h2v-2h2l1.43-1.43a5 5 0 0 0 5.5-1.06 5 5 0 0 0 0-7.07M15 9h.01",
  toggle: "M2 12a5 5 0 0 1 5-5h10a5 5 0 0 1 0 10H7a5 5 0 0 1-5-5M14 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  fan: "M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M12 10c0-4 1-7 4-7s3 4-1.5 7M14 12c4 0 7 1 7 4s-4 3-7-1.5M12 14c0 4-1 7-4 7s-3-4 1.5-7M10 12c-4 0-7-1-7-4s4-3 7 1.5",
  lock: "M5 13a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM8 11V7a4 4 0 1 1 8 0v4M12 15v2",
  thermo: "M10 13.5V5a2 2 0 1 1 4 0v8.5a4 4 0 1 1-4 0M10 9h4",
  speaker: "M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M9 14a3 3 0 1 0 6 0 3 3 0 1 0-6 0M12 7v.01",
  tv: "M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM16 3l-4 4-4-4",
  camera: "M5 7h1a2 2 0 0 0 2-2 1 1 0 0 1 1-1h6a1 1 0 0 1 1 1 2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2M9 13a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  shade: "M4 4h16M5 4v11h14V4M5 8h14M5 12h14M12 15v3M12 21a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3",
  sensor: "M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M8.5 8.5a5 5 0 0 0 0 7M15.5 15.5a5 5 0 0 0 0-7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 18.4a9 9 0 0 0 0-12.8",
  plug: "M9.8 6l8.2 8.2-2 2.1a5.8 5.8 0 1 1-8.3-8.2zM4 20l3.5-3.5M15 4l-3.5 3.5M20 9l-3.5 3.5",
  garage: "M3 21V8l9-5 9 5v13M7 21v-9h10v9M7 15h10M7 18h10",
  info: "M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0M12 8h.01M11 12h1v4h1",
  play: "M7 4v16l13-8z",
  wifi: "M12 18h.01M9.17 15.17a4 4 0 0 1 5.66 0M6.34 12.34a8 8 0 0 1 11.32 0M3.5 9.5a12 12 0 0 1 17 0",
  sparkles: "M16 18a2 2 0 0 1 2 2 2 2 0 0 1 2-2 2 2 0 0 1-2-2 2 2 0 0 1-2 2zm0-12a2 2 0 0 1 2 2 2 2 0 0 1 2-2 2 2 0 0 1-2-2 2 2 0 0 1-2 2zM9 18a6 6 0 0 1 6-6 6 6 0 0 1-6-6 6 6 0 0 1-6 6 6 6 0 0 1 6 6",
  bolt: "M13 3v7h6l-8 11v-7H5l8-11",
  code: "M7 8l-4 4 4 4M17 8l4 4-4 4M14 4l-4 16",
  chip: "M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM9 9h6v6H9z",
  doc: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6",
  download: "M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 11l5 5 5-5M12 4v12",
  back: "M5 12h14M5 12l6 6M5 12l6-6",
  power: "M7 6a7.75 7.75 0 1 0 10 0M12 4v8",
  puzzle: "M4 7h3a1 1 0 0 0 1-1V5a2 2 0 0 1 4 0v1a1 1 0 0 0 1 1h3a1 1 0 0 1 1 1v3a1 1 0 0 0 1 1h1a2 2 0 0 1 0 4h-1a1 1 0 0 0-1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-1a2 2 0 0 0-4 0v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1h1a2 2 0 0 0 0-4H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1",
  device: "M3 5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM7 20h10M9 16v4M15 16v4",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  left: "M15 6l-6 6 6 6",
  minus: "M5 12h14",
  pause: "M6 5h4v14H6zM14 5h4v14h-4z",
  prev: "M20 5v14l-12-7zM4 5v14",
  next: "M4 5v14l12-7zM20 5v14",
  volume: "M15 8a5 5 0 0 1 0 8M17.7 5a9 9 0 0 1 0 14M6 15H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h2l3.5-4.5A.8.8 0 0 1 11 5v14a.8.8 0 0 1-1.5.5z",
  tag: "M7.5 7.5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0M3 6v5.17a2 2 0 0 0 .59 1.42l7.83 7.83a2 2 0 0 0 2.82 0l5.17-5.17a2 2 0 0 0 0-2.82L11.58 3.59A2 2 0 0 0 10.17 3H6a3 3 0 0 0-3 3",
  mic: "M9 5a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 10a7 7 0 0 0 14 0M8 21h8M12 17v4",
  copy: "M7 7m0 2.67a2.67 2.67 0 0 1 2.67-2.67h8.66a2.67 2.67 0 0 1 2.67 2.67v8.66a2.67 2.67 0 0 1-2.67 2.67h-8.66A2.67 2.67 0 0 1 7 18.33zM4.01 16.74A2 2 0 0 1 3 15V5c0-1.1.9-2 2-2h10c.75 0 1.16.38 1.5 1",
  reset: "M20 11A8.1 8.1 0 0 0 4.5 9M4 5v4h4M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4",
  cloud: "M6.66 18.6C4.1 18.6 2 16.6 2 14.12c0-2.47 2.1-4.47 4.66-4.47.39-1.76 1.79-3.2 3.67-3.77 1.88-.57 3.96-.18 5.44 1 1.48 1.2 2.13 3.03 1.73 4.78h.99c1.93 0 3.5 1.56 3.5 3.48 0 1.92-1.57 3.48-3.5 3.48H6.66",
};

// Wake, the outline drop from the app (WakeMascot.swift): one blue → periwinkle → pink line.
let wakeIds = 0;
export function wakeLogo(width = 66, { shadow = true } = {}) {
  const id = `wk${++wakeIds}`;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 120 118");
  svg.setAttribute("width", width);
  svg.setAttribute("height", Math.round(width * 118 / 120));
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("wake-logo");
  if (shadow) svg.style.filter = "drop-shadow(0 6px 12px rgba(142,134,236,0.35))";
  svg.innerHTML = `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="26" y1="6" x2="94" y2="120">`
    + `<stop offset="0" stop-color="#3A8FD9"/><stop offset=".5" stop-color="#8E86EC"/><stop offset="1" stop-color="#F26FAE"/></linearGradient></defs>`
    + `<g transform="translate(10,2)"><path d="M60 17C63 36 84 53 84 76C84 97 69 108 50 108C31 108 16 97 16 76C16 54 39 39 51.5 24C54 21 55 18 56 15Q58 10.5 60 17Z" fill="none" stroke="url(#${id})" stroke-width="7" stroke-linejoin="round"/>`
    + `<circle cx="42" cy="77" r="5" fill="url(#${id})"/><circle cx="58" cy="77" r="5" fill="url(#${id})"/>`
    + `<path d="M45.5 88.5Q50 91.5 54.5 88.5" fill="none" stroke="url(#${id})" stroke-width="5" stroke-linecap="round"/></g>`;
  return svg;
}

export function icon(name, size = 20) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("icon");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", PATHS[name] || PATHS.plus);
  svg.append(p);
  return svg;
}

export function toast(message, kind = "ok") {
  let host = document.getElementById("toasts");
  if (!host) {
    host = h("div", { id: "toasts", role: "status", "aria-live": "polite" });
    document.body.append(host);
  }
  const t = h("div", { class: `toast ${kind}` }, icon(kind === "error" ? "alert" : "check", 18), h("span", {}, message));
  host.append(t);
  setTimeout(() => t.classList.add("out"), 3200);
  setTimeout(() => t.remove(), 3600);
}

// A sheet that slides up over the page. Returns { body, close }.
export function sheet(title, { onClose, wide = false } = {}) {
  const prevFocus = document.activeElement;
  const body = h("div", { class: "sheet-body" });
  const titleEl = h("h2", { class: "sheet-title", id: "sheet-title" }, title);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    wrap.classList.add("out");
    setTimeout(() => wrap.remove(), 200);
    document.removeEventListener("keydown", onKey);
    if (onClose) onClose();
    if (prevFocus && prevFocus.focus) prevFocus.focus();
  };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  const panel = h("div", { class: `sheet ${wide ? "wide" : ""}`, role: "dialog", "aria-modal": "true", "aria-labelledby": "sheet-title" },
    h("div", { class: "sheet-head" }, titleEl,
      h("button", { class: "icon-btn", "aria-label": "Close", onclick: close }, icon("x"))),
    body);
  const wrap = h("div", { class: "scrim", onclick: (e) => { if (e.target === wrap) close(); } }, panel);
  document.body.append(wrap);
  document.addEventListener("keydown", onKey);
  setTimeout(() => panel.querySelector("button, input, select")?.focus(), 50);
  return { body, close, setTitle: (t) => (titleEl.textContent = t) };
}

export function confirmSheet(title, message, actionLabel, { danger = true } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const s = sheet(title, { onClose: () => { if (!answered) resolve(false); } });
    s.body.append(
      h("p", { class: "muted" }, message),
      h("div", { class: "actions" },
        h("button", { class: "btn ghost", onclick: () => s.close() }, "Cancel"),
        h("button", { class: `btn ${danger ? "danger" : "primary"}`, onclick: () => { answered = true; resolve(true); s.close(); } }, actionLabel)),
    );
  });
}

export function field(label, input, hint, errorText) {
  const id = input.id || `f_${Math.random().toString(36).slice(2, 8)}`;
  input.id = id;
  const err = h("p", { class: "field-error", id: `${id}_err`, role: "alert" }, errorText || "");
  if (errorText) input.setAttribute("aria-invalid", "true");
  input.setAttribute("aria-describedby", `${id}_err`);
  return h("div", { class: "field" },
    h("label", { for: id }, label),
    input,
    hint ? h("p", { class: "hint" }, hint) : null,
    err);
}

export function setError(fieldEl, text) {
  const input = fieldEl.querySelector("input, select, textarea");
  const err = fieldEl.querySelector(".field-error");
  err.textContent = text || "";
  if (text) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

export function busy(button, on, label) {
  if (on) {
    button.dataset.label = button.textContent;
    button.disabled = true;
    button.classList.add("busy");
    if (label) button.textContent = label;
  } else {
    button.disabled = false;
    button.classList.remove("busy");
    if (button.dataset.label) button.textContent = button.dataset.label;
  }
}

export function spinner(text) {
  return h("div", { class: "loading" }, h("span", { class: "spin", "aria-hidden": "true" }), text ? h("span", {}, text) : null);
}

// The one full-screen status view for starting up, reconnecting and setting up: the Wake drop
// breathing on the glow, a title, a line of text, and three soft dots while something's happening.
// The same look is in index.html (before anything loads) and in the Pi's own start page.
export function statusView({ title = "", text = "", busy = true, actions = null, extra = null } = {}) {
  const t = h("h1", { class: "status-title" }, title);
  const p = h("p", { class: "status-text" }, text);
  const el = h("div", { class: "status-screen", role: "status", "aria-live": "polite" },
    h("div", { class: "status-glow", "aria-hidden": "true" }),
    h("div", { class: "status-body" },
      h("div", { class: "status-logo" }, wakeLogo(72, { shadow: false })),
      t, p, extra,
      h("div", { class: "dots", "aria-hidden": "true", hidden: !busy }, h("i"), h("i"), h("i")),
      actions ? h("div", { class: "status-actions" }, actions) : null));
  el.set = (next) => {
    if (next.title !== undefined) t.textContent = next.title;
    if (next.text !== undefined) p.textContent = next.text;
    t.hidden = !t.textContent; p.hidden = !p.textContent;
  };
  el.set({ title, text });
  return el;
}

export function empty(iconName, title, text, action) {
  return h("div", { class: "empty" },
    h("div", { class: "empty-icon" }, icon(iconName, 28)),
    h("h3", {}, title),
    text ? h("p", { class: "muted" }, text) : null,
    action || null);
}

// Very small, safe Markdown: **bold**, [links](url), line breaks.
export function md(text) {
  const esc = String(text || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const html = esc
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\n/g, "<br>");
  return h("p", { class: "md", html });
}

export function select(options, value) {
  const s = h("select", {});
  for (const [v, label] of options) {
    const o = h("option", { value: v }, label);
    if (v === value || (v === "" && (value === null || value === undefined))) o.selected = true;
    s.append(o);
  }
  return s;
}

// Device kinds: icon + colour (from the Wake app's "Colour by device kind").
export const KIND_STYLE = {
  lights: ["bulb", "#FFD60A"], music: ["speaker", "#FF6FA8"], video: ["tv", "#BF5AF2"], fans: ["fan", "#64D2FF"],
  shades: ["shade", "#3E8BFF"], locks: ["lock", "#FF9F0A"], switches: ["power", "#30D158"], cameras: ["camera", "#A9B1FF"],
  light: ["bulb", "#FFD60A"], switch: ["toggle", "#30D158"], outlet: ["plug", "#30D158"], fan: ["fan", "#64D2FF"],
  lock: ["lock", "#FF9F0A"], climate: ["thermo", "#FF9F0A"], cover: ["shade", "#3E8BFF"], garage: ["garage", "#A2845E"],
  media_player: ["speaker", "#FF6FA8"], tv: ["tv", "#BF5AF2"], camera: ["camera", "#A9B1FF"],
  binary_sensor: ["sensor", "#8E8E93"], sensor: ["sensor", "#8E8E93"], valve: ["toggle", "#3E8BFF"], siren: ["alert", "#FF6961"],
  scene: ["sparkles", "#A9B1FF"], script: ["code", "#8E8E93"], automation: ["bolt", "#8E8E93"], update: ["download", "#8E8E93"],
  device: ["device", "#8E8E93"],
};

// Round icon in the device's kind colour. `on` fills it like an "on" tile in the app.
export function kindIcon(kind, { on = false, size = 36, iconName = null } = {}) {
  const [kindIc, color] = KIND_STYLE[kind] || KIND_STYLE.device;
  const ic = iconName || kindIc;
  const el = h("span", { class: `kind-ic ${on ? "on" : ""}`, "aria-hidden": "true", style: { "--k": color, width: `${size}px`, height: `${size}px` } }, icon(ic, Math.round(size * 0.5)));
  return el;
}

// Small ALL-CAPS label, like the labels inside boxes in the Wake app.
export function caps(text, cls = "") {
  return h("span", { class: `caps ${cls}` }, text);
}
