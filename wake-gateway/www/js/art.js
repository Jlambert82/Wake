// Wake setup — the app's drawn pictures (ScenePictures.swift): the "dusk" home backdrop and scene cards.

const SKY = {
  sunrise: ["#E8B466", "#B9722F"], cinema: ["#7A1E24", "#3E0C12"], stars: ["#1B2A4A", "#0E1528"],
  candlelight: ["#5A3A1E", "#2A190C"], beach: ["#9CC6E0", "#E7CFA2"], forest: ["#355640", "#16251B"],
  rain: ["#4B5566", "#262C36"], city: ["#232A3D", "#111521"], dusk: ["#1C2433", "#3B4560", "#8A6A72", "#D99A73"],
  plain: ["#2C2C2E", "#1C1C1E"],
};

// A sensible picture from a scene's name ("Good night" gets stars, "Movie night" a cinema).
export function suggested(name) {
  const n = (name || "").toLowerCase();
  const rules = [
    [["morning", "wake", "sunrise", "rise"], "sunrise"], [["movie", "film", "tv", "cinema", "theater", "theatre", "show"], "cinema"],
    [["night", "sleep", "bed", "nap"], "stars"], [["dinner", "dining", "romantic", "candle", "date"], "candlelight"],
    [["relax", "chill", "calm", "read", "spa", "bath"], "beach"], [["garden", "patio", "outside", "yard", "porch"], "forest"],
    [["away", "leave", "vacation", "goodbye", "out"], "city"], [["evening", "sunset", "home", "welcome", "arrive"], "dusk"],
    [["storm", "rain"], "rain"],
  ];
  return rules.find(([words]) => words.some((w) => n.includes(w)))?.[1] || "plain";
}

// SVG markup for a picture, drawn on a 400×250 canvas and scaled to fill its box.
export function pictureSVG(kind) {
  const W = 400, H = 250;
  const sky = SKY[kind] || SKY.plain;
  const id = `g${Math.random().toString(36).slice(2, 8)}`;
  const stops = sky.map((c, i) => `<stop offset="${sky.length === 1 ? 0 : i / (sky.length - 1)}" stop-color="${c}"/>`).join("");
  const hill = (top, color) => `<path d="M0 ${H * top} C ${W * 0.35} ${H * (top - 0.14)}, ${W * 0.6} ${H * (top + 0.08)}, ${W} ${H * (top - 0.04)} L ${W} ${H} L 0 ${H} Z" fill="${color}"/>`;
  const circle = (x, y, r, color) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`;
  let shapes = "";
  switch (kind) {
    case "sunrise": shapes = circle(W * 0.74, H * 0.62, H * 0.24, "rgba(255,226,168,.9)") + hill(0.78, "rgba(138,85,40,.8)"); break;
    case "cinema": shapes = `<path d="M${W} 0 L${W * 0.5} ${H} L${W} ${H}Z" fill="rgba(255,255,255,.08)"/>` + circle(W * 0.84, H * 0.26, H * 0.08, "rgba(255,243,224,.9)"); break;
    case "stars": shapes = [[0.12, 0.2], [0.4, 0.14], [0.64, 0.3], [0.86, 0.16], [0.74, 0.46], [0.28, 0.42]].map(([x, y]) => circle(W * x, H * y, 1.6, "#fff")).join("") + hill(0.84, "#0B1220"); break;
    case "candlelight": shapes = `<defs><radialGradient id="${id}c" cx="50%" cy="65%" r="50%"><stop offset="0" stop-color="rgba(255,190,110,.55)"/><stop offset="1" stop-color="rgba(255,190,110,0)"/></radialGradient></defs><ellipse cx="${W / 2}" cy="${H * 0.65}" rx="${W * 0.25}" ry="${H * 0.5}" fill="url(#${id}c)"/>`; break;
    case "beach": shapes = `<rect x="0" y="${H * 0.62}" width="${W}" height="${H * 0.12}" fill="rgba(60,120,160,.55)"/>`; break;
    case "forest": shapes = Array.from({ length: 6 }, (_, i) => { const x = W * (0.08 + i * 0.17), top = H * (0.38 + (i % 2) * 0.12); return `<path d="M${x} ${top} L${x - W * 0.07} ${H * 0.9} L${x + W * 0.07} ${H * 0.9}Z" fill="rgba(0,0,0,.35)"/>`; }).join(""); break;
    case "rain": shapes = Array.from({ length: 14 }, (_, i) => { const x = W * i / 13, y = H * ((i * 37) % 60) / 100; return `<path d="M${x} ${y} L${x - 4} ${y + 12}" stroke="rgba(255,255,255,.18)"/>`; }).join(""); break;
    case "city": shapes = Array.from({ length: 7 }, (_, i) => { const bw = W / 8, bh = H * (0.25 + ((i * 29) % 30) / 100), x = i * bw * 1.15; return `<rect x="${x}" y="${H - bh}" width="${bw}" height="${bh}" fill="rgba(0,0,0,.35)"/>` + circle(x + bw / 2, H - bh * 0.6, 1.6, "rgba(255,210,140,.8)"); }).join(""); break;
    case "dusk": shapes = hill(0.72, "#232838") + hill(0.8, "#181C29") + hill(0.88, "#0F121B"); break;
    default: break;
  }
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<defs><linearGradient id="${id}" x1="0" y1="0" x2="0.2" y2="1">${stops}</linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#${id})"/>${shapes}</svg>`;
}

// The backdrop behind the main pages: the dusk picture, darkened at the top, fading into the page.
// Wake Glow ("Aurora", WakeGlow in the app): the background color with four soft lights,
// laid out for a 390-wide phone and scaled to the window (up to 2.2×).
export function backdrop() {
  const el = document.createElement("div");
  el.className = "glow";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = '<i class="g1"></i><i class="g2"></i><i class="g3"></i><i class="g4"></i>';
  return el;
}
const scaleGlow = () => document.documentElement.style.setProperty("--glow-s", String(Math.min(Math.max(window.innerWidth / 390, 1), 2.2)));
scaleGlow();
window.addEventListener("resize", scaleGlow);
