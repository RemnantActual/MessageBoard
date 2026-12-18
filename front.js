// FRONT: the little enemies that come out while the board is set to a faction (a "Front: ..." post,
// or an active order with a front on it). The board loads this file only while a front is up.
// Everything here lives in #front, and only the enemies themselves take taps.
(() => {
"use strict";
const calm = matchMedia("(prefers-reduced-motion: reduce)");

const css = `
#front { position: fixed; inset: 0; z-index: 3; pointer-events: none; overflow: hidden; contain: strict; }
#front .foe { position: absolute; left: 0; top: 0; pointer-events: auto; cursor: crosshair; padding: 6px; margin: -6px; -webkit-tap-highlight-color: transparent; touch-action: manipulation; will-change: transform; }
#front svg { display: block; overflow: visible; shape-rendering: crispEdges; }
#front .foe svg { filter: drop-shadow(0 3px 0 rgba(0, 0, 0, 0.6)); }
#front .foe.left svg { transform: scaleX(-1); }
/* Two frames each: they swap while a unit moves, and always for flyers. */
#front .f1 { visibility: hidden; }
#front .moving .f0, #front .air .f0 { animation: front-a 0.36s steps(1) infinite; }
#front .moving .f1, #front .air .f1 { animation: front-b 0.36s steps(1) infinite; }
@keyframes front-a { 0% { visibility: visible; } 50% { visibility: hidden; } }
@keyframes front-b { 0% { visibility: hidden; } 50% { visibility: visible; } }
#front .air > svg, #front .float > svg { animation: front-bob 1.6s steps(4) infinite; }
@keyframes front-bob { 50% { translate: 0 -6px; } }
#front .splat { position: absolute; left: 0; top: 0; pointer-events: none; }
#front .splat svg { animation: front-burst 0.9s steps(6) both; }
@keyframes front-burst { 0% { transform: scale(0.4); opacity: 1; } 40% { transform: scale(1); opacity: 1; } 100% { transform: scale(1.15); opacity: 0; } }
#front-chip { position: fixed; left: 12px; bottom: 12px; z-index: 4; pointer-events: none; padding: 6px 10px; border: 1px solid var(--rule-hi); background: rgba(0, 0, 0, 0.78); color: var(--muted); font: 12px/1.2 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
#front-chip b { color: var(--green); font-weight: 400; }
#front-chip span { color: var(--text); }
@media (max-width: 520px) { #front-chip { left: 8px; bottom: 8px; font-size: 11px; padding: 5px 8px; } }
@media (prefers-reduced-motion: reduce) { #front * { animation: none !important; } }
`;

// Pixel art, all facing right: one character per pixel, a space for nothing. Two frames each.
const PAL = {
  // bugs
  o: "#a84a12", d: "#5c2306", h: "#6b2a08", y: "#ffd36b", m: "#f0c070", l: "#2a1205",
  // bots
  g: "#4f565e", G: "#3b4046", s: "#3b4046", S: "#2a2e33", k: "#17191c", r: "#ff3b3b", P: "#9aa3ad",
  // squids
  v: "#2f2152", b: "#120b24", c: "#5ff0ff", p: "#7c5cd6", u: "#b48cff", w: "#e9f7ff",
  // splats
  Y: "#ffcf5a", O: "#e08a20"
};
// Each faction has its own shades: 1 outline, 2 base, 3 lit, 4 highlight, plus its own glow colours.
const BUG = { 1: "#3a1606", 2: "#8f3a0c", 3: "#c25e1c", 4: "#ee9a4a", y: "#ffd36b", m: "#f3d39a", l: "#2e1204" };
const BOT = { 1: "#121417", 2: "#2b3036", 3: "#474e56", 4: "#7d868f", R: "#ff3b3b", r: "#a51e1e", k: "#0c0d0f" };
const SQUID = { 1: "#140c2a", 2: "#2c1f55", 3: "#46348a", 4: "#7c5cd6", c: "#5ff0ff", C: "#c8fdff" };
// The second frame is the first with some rows swapped.
const alt = (rows, swap) => rows.map((r, i) => swap[i] ?? r);

const SCUTTLER = [
  "        2   2   2",
  "       232 232 232",
  "     1123311233112331",
  "    123444332344433234431",
  "   12333333233333323333321",
  "   12222222122222212222221 111",
  "   1122222211222222112222211331",
  "    111111111111111111111123y3m",
  "     l  l   l  l   l   l 1331 m",
  "    l   l   l   l  l    l 11  m",
  "   l    l  l     l  l    l"
];
const BRUISER = [
  "                       44443",
  "          2  2  2    44333331",
  "        12312312312 4333222221",
  "      1233333333333143322222221",
  "     123444343434443143222222221",
  "    12333333333333331432222222221",
  "    12222222222222221432222222221m",
  "   122222222222222221432222222yy1mm",
  "   1222222222222222213322222222211m",
  "   12222222222222222133222222221 mm",
  "    1222222222222221 1332222221",
  "     11222222222211   11111111",
  "       1111111111",
  "     l   l   l    l   l",
  "    l   l     l    l   l",
  "   ll  ll      ll   ll  ll"
];
const TROOPER = [
  "       11111111",
  "      1344444431",
  "      1333333331",
  "      1RRRRRRRR1",
  "      1222222221",
  "       11122111",
  "   1111113331111111",
  "  134444444444444431",
  "  133333333333333331",
  "  1332r2222222222231kkkkkkkkkkk",
  "  133222222222222231k333kkkkkkk",
  "  13322222R222222231kkkk",
  "  1332222222222222311",
  "   13322222222222231",
  "    111111111111111",
  "     12221   12221",
  "     13331   13331",
  "     1221     1221",
  "    1221      1221",
  "    1221       1221",
  "   12221      12221",
  "   11111      11111"
];
const BRUTE = [
  "           111111",
  "          13444431",
  "          1RRRRRR1",
  "          13333331",
  "   1111111111111111111111",
  "  134444444444444444444431",
  "  1333333333333333333333311",
  "  13322222222222222222233331",
  "  1332222r222222222222233331kkkkkkkkkk",
  "  133222222222222222222333311k3333333kk",
  "  1332222222RRR22222222333311kkkkkkkkkkk",
  "  133222222222222222222333311k1",
  "  13322222222222222222233331",
  "  1333333333333333333333331",
  "   1222222222222222222221",
  "   1111111111111111111111",
  "     1222221    1222221",
  "     1333331    1333331",
  "     1222221    1222221",
  "     1222221    1222221",
  "    12222221   12222221",
  "    13333331   13333331",
  "   111111111  111111111"
];
const DRIFTER = [
  "      1111",
  "     134431",
  "    13333331",
  "    13333331",
  "    1cc22cc1",
  "    13333331",
  "     133331",
  "      1331",
  "   1112222111",
  "  134422224431",
  "  133c2222c331",
  "  1331222213331",
  " 1331 1221 1331",
  " 131  1cc1  131",
  " 1c1  1221  1c1",
  "  1   1221   1",
  "     122221",
  "     122221",
  "    12222221",
  "    12222221",
  "   1222cc2221",
  "   1222222221",
  "  122222222221",
  "  1cccccccccc1",
  "",
  "    cCCCCCCc",
  "",
  "     cccccc"
];
const SCOUT = [
  "        111111",
  "       13CCCC31",
  "      1344444431",
  "  11111333333331111",
  " 1344444444444444431",
  "1c3333333333333333c31",
  " 11222222222222222211",
  "   1111cc1111cc1111",
  "",
  "      c   cc   c",
  "        c    c"
];

const SPRITES = {
  scuttler: { scale: 2, pal: BUG, frames: [SCUTTLER, alt(SCUTTLER, {
    8: "     l   l  l   l   l  l 1331 m",
    9: "     l   l   l  l   l   l11   m",
    10: "     l   l   l  l   l   l" })] },
  bruiser: { scale: 2, pal: BUG, frames: [BRUISER, alt(BRUISER, {
    13: "      l   l  l    l   l",
    14: "      l   l  l     l   l",
    15: "     ll  ll  ll    ll  ll" })] },
  trooper: { scale: 2, pal: BOT, frames: [TROOPER, alt(TROOPER, {
    15: "      12221 12221",
    16: "      13331 13331",
    17: "       1221 1221",
    18: "       1221 1221",
    19: "       1221 1221",
    20: "      12221 12221",
    21: "      11111 11111" })] },
  brute: { scale: 2, pal: BOT, frames: [BRUTE, alt(BRUTE, {
    2: "          1rrrrrr1",
    18: "     1222221     1222221",
    19: "      1222221    1222221",
    20: "      12222221   12222221",
    21: "      13333331   13333331",
    22: "     111111111  111111111" })] },
  drifter: { scale: 2, pal: SQUID, frames: [DRIFTER, alt(DRIFTER, {
    4: "    1CC22CC1",
    25: "     cccccc",
    27: "    cCCCCCCc" })] },
  scout: { scale: 2, pal: SQUID, frames: [SCOUT, alt(SCOUT, {
    7: "   1111CC1111CC1111",
    9: "       c  cc  c",
    10: "      c      c" })] },
  goo: { scale: 3, frames: [[
    "  Y    Y",
    " Y  OO   Y",
    "   OOOO",
    "Y OOOOOO  Y",
    "  OOOOOO",
    " dOOOOOOOOd",
    "  dddddddd"
  ]] },
  sparks: { scale: 3, frames: [[
    "Y   Y   Y",
    " Y  Y  Y",
    "  Y r Y",
    "YYYrrrYYY",
    "  Y r Y",
    " Y  Y  Y",
    "Y   Y   Y"
  ]] },
  rings: { scale: 3, frames: [[
    "   cccc",
    "  c    c",
    " c pppp c",
    "c p    p c",
    "c p ww p c",
    "c p ww p c",
    "c p    p c",
    " c pppp c",
    "  c    c",
    "   cccc"
  ]] }
};

// Draws a sprite as an SVG of squares, one run of same-coloured pixels per rect.
const drawn = {};
function draw(name) {
  if (drawn[name]) return drawn[name];
  const { scale, frames, pal } = SPRITES[name];
  const cols = Math.max(...frames.flat().map((r) => r.length)), rows = Math.max(...frames.map((f) => f.length));
  const g = frames.map((rowsOf, i) => {
    let rects = "";
    rowsOf.forEach((row, y) => {
      for (let x = 0; x < row.length;) {
        const ch = row[x];
        let n = 1;
        while (row[x + n] === ch) n++;
        const fill = (pal ?? PAL)[ch];
        if (fill) rects += `<rect x="${x}" y="${y}" width="${n}" height="1" fill="${fill}"/>`;
        x += n;
      }
    });
    return `<g class="f${i}">${rects}</g>`;
  }).join("");
  const w = cols * scale, h = rows * scale;
  return (drawn[name] = { w, h, svg: `<svg width="${w}" height="${h}" viewBox="0 0 ${cols} ${rows}">${g}</svg>` });
}

// Ground units walk the bottom of the screen; air units cross the middle.
const FACTIONS = {
  terminids: { splat: "goo", units: [
    { art: "scuttler", speed: [70, 110], ground: true, weight: 3 },
    { art: "bruiser", speed: [40, 62], ground: true, weight: 1 }
  ] },
  automatons: { splat: "sparks", units: [
    { art: "trooper", speed: [26, 40], ground: true, weight: 3 },
    { art: "brute", speed: [16, 26], ground: true, weight: 1 }
  ] },
  illuminate: { splat: "rings", units: [
    { art: "drifter", speed: [20, 32], ground: true, float: true, weight: 2 },
    { art: "scout", speed: [35, 60], air: true, weight: 2 }
  ] }
};
for (const f of Object.values(FACTIONS)) for (const u of f.units) Object.assign(u, draw(u.art));

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (units) => { let r = Math.random() * units.reduce((s, u) => s + u.weight, 0); return units.find((u) => (r -= u.weight) < 0) ?? units[0]; };
const cap = () => (calm.matches ? 3 : innerWidth < 600 ? 3 : 6);

// Kills stay on this device, one count per faction.
const KILLS = "front-kills";
const kills = () => { try { return JSON.parse(localStorage.getItem(KILLS)) || {}; } catch { return {}; } };
function addKill(f) {
  const k = kills();
  k[f] = (k[f] || 0) + 1;
  try { localStorage.setItem(KILLS, JSON.stringify(k)); } catch { /* storage blocked */ }
  return k[f];
}

let faction = null, layer = null, chip = null, foes = [], frame = 0, lastT = 0, spawnAt = 0;

// Says how many you've squashed, never which side they're on. Shows from the first one.
function showChip() {
  const n = kills()[faction] || 0;
  chip.classList.toggle("none", !n);
  chip.innerHTML = `<b>// Kills</b> <span>${n}</span>`;
}

function spawn(now) {
  const u = pick(FACTIONS[faction].units);
  const el = document.createElement("div");
  el.className = `foe${u.air ? " air" : ""}${u.float ? " float" : ""}`;
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = u.svg;
  const fromLeft = Math.random() < 0.5;
  const foe = { el, u, dir: fromLeft ? 1 : -1, speed: rand(...u.speed), x: fromLeft ? -u.w - 10 : innerWidth + 10, y: 0, base: 0, phase: rand(0, 6.3), stopUntil: 0, peek: 0 };
  if (u.air) foe.base = rand(Math.max(110, innerHeight * 0.2), innerHeight * 0.62);
  // Some ground units only peek in from the edge, wait, and go back.
  if (u.ground && Math.random() < 0.3) foe.peek = rand(30, 90);
  if (calm.matches) { // nothing moves: they're just there
    foe.x = rand(70, innerWidth - u.w - 20);
    foe.dir = Math.random() < 0.5 ? 1 : -1;
    foe.speed = 0;
  }
  el.addEventListener("pointerdown", (e) => { e.preventDefault(); kill(foe); });
  layer.append(el);
  foes.push(foe);
  place(foe, now);
}

function place(foe, now) {
  const { u } = foe;
  foe.y = u.air ? foe.base + Math.sin(now / 900 + foe.phase) * 14 : innerHeight - u.h - 4;
  // Whole pixels, so the art stays sharp.
  foe.el.style.transform = `translate3d(${Math.round(foe.x)}px, ${Math.round(foe.y)}px, 0)`;
  foe.el.classList.toggle("left", foe.dir < 0);
  foe.el.classList.toggle("moving", foe.speed > 0 && now >= foe.stopUntil);
}

function kill(foe) {
  if (!foes.includes(foe)) return;
  foes = foes.filter((f) => f !== foe);
  const s = document.createElement("div");
  s.className = "splat";
  const { w, h, svg } = draw(FACTIONS[faction].splat);
  s.innerHTML = svg;
  s.style.transform = `translate3d(${Math.round(foe.x + foe.u.w / 2 - w / 2)}px, ${Math.round(foe.y + foe.u.h - h)}px, 0)`;
  foe.el.replaceWith(s);
  setTimeout(() => s.remove(), 1000);
  addKill(faction);
  showChip();
  chip.hidden = false;
  spawnAt = performance.now() + rand(2500, 5000);
}

function step(now) {
  frame = requestAnimationFrame(step);
  const dt = Math.min(0.05, (now - (lastT || now)) / 1000);
  lastT = now;
  if (now >= spawnAt && foes.length < cap()) { spawn(now); spawnAt = now + rand(2500, 6500); }
  for (const foe of foes) {
    if (now >= foe.stopUntil) {
      foe.x += foe.dir * foe.speed * dt;
      // Now and then a walker stops to look around, or turns back.
      if (foe.u.ground && !foe.peek && Math.random() < dt * 0.25) foe.stopUntil = now + rand(500, 1800);
      if (foe.u.ground && !foe.peek && Math.random() < dt * 0.05) foe.dir *= -1;
    }
    if (foe.peek) {
      const inside = foe.dir > 0 ? foe.x + foe.u.w : innerWidth - foe.x;
      if (inside >= foe.peek) { foe.peek = 0; foe.dir *= -1; foe.stopUntil = now + rand(900, 2200); foe.leaving = true; }
    }
    place(foe, now);
  }
  // Gone off either side.
  for (const foe of foes.filter((f) => f.x < -f.u.w - 40 || f.x > innerWidth + 40 || (f.leaving && (f.x < -f.u.w || f.x > innerWidth)))) {
    foe.el.remove();
    foes = foes.filter((f) => f !== foe);
  }
}

// They sit out the game tab and hidden pages, and come back after.
function awake() { return faction && !document.hidden && location.hash !== "#nullroute"; }
function run() {
  cancelAnimationFrame(frame);
  frame = 0;
  if (!layer) return;
  layer.hidden = !awake();
  chip.hidden = !awake() || chip.classList.contains("none");
  if (!awake()) return;
  lastT = 0;
  if (calm.matches) {
    while (foes.length < cap()) spawn(performance.now());
    return;
  }
  spawnAt = Math.min(spawnAt, performance.now() + 1200);
  frame = requestAnimationFrame(step);
}

function set(f) {
  f = FACTIONS[f] ? f : null;
  if (f === faction) return;
  faction = f;
  foes = [];
  layer?.remove();
  chip?.remove();
  layer = chip = null;
  cancelAnimationFrame(frame);
  if (!f) return;
  if (!document.getElementById("front-css")) document.head.append(Object.assign(document.createElement("style"), { id: "front-css", textContent: css }));
  layer = Object.assign(document.createElement("div"), { id: "front" });
  layer.setAttribute("aria-hidden", "true");
  chip = Object.assign(document.createElement("div"), { id: "front-chip" });
  document.body.append(layer, chip);
  showChip();
  spawnAt = 0;
  run();
}

document.addEventListener("visibilitychange", run);
addEventListener("hashchange", run);
// In calm mode, squashed ones come back after a while.
setInterval(() => { if (calm.matches && awake() && foes.length < cap()) spawn(performance.now()); }, 9000);

window.Front = { set };
})();
