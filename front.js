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
const SPRITES = {
  scav: { scale: 3, frames: [[
    "   d  d  d",
    "  dodddoddod",
    " doooooooooodhh",
    " oddoooddooodhhhh",
    " ooooooooooodhhyhm",
    " doooooooooodhhhh m",
    "  ddoooooodd hhh",
    "  l  l  l   l",
    " l   l   l   l",
    "l   l     l   l"
  ], [
    "   d  d  d",
    "  dodddoddod",
    " doooooooooodhh",
    " oddoooddooodhhhh",
    " ooooooooooodhhyhm",
    " doooooooooodhhhhm",
    "  ddoooooodd hhh",
    "  l  l  l   l",
    "   l  l  l   l",
    "   l   l  l   l"
  ]] },
  warrior: { scale: 3, frames: [[
    "                 mmm",
    "                m   m",
    "   d  d  d     m",
    "  dddoddoddd  m",
    " doooooooooodm",
    "doooddooodddoodd",
    "oooooooooooooodhhh",
    "oddoooddoooddoodhhhhh",
    "oooooooooooooodhhhyhh m",
    "doooooooooooooodhhhhhmm",
    " dooooooooooood  hhh",
    "  ddoooooooodd",
    "   l   l   l   l",
    "  l   l     l   l",
    " l   l       l   l",
    "l    l        l   l"
  ], [
    "                mmm",
    "               m   m",
    "   d  d  d     m",
    "  dddoddoddd  m",
    " doooooooooodm",
    "doooddooodddoodd",
    "oooooooooooooodhhh",
    "oddoooddoooddoodhhhhh",
    "oooooooooooooodhhhyhhm",
    "doooooooooooooodhhhhhmm",
    " dooooooooooood  hhh",
    "  ddoooooooodd",
    "   l   l   l   l",
    "    l   l   l   l",
    "    l    l   l   l",
    "    l    l   l    l"
  ]] },
  trooper: { scale: 3, frames: [[
    "   gggggg",
    "   gGGGGg",
    "   grrrrrr",
    "   gggggg",
    "    kkkk",
    "  ssssssss",
    " sSSSSSSSs",
    " sSrSSSSSkkkkkk",
    " sSSSSSSSk",
    " sssssssss",
    "  sSSSSSs",
    "  sssssss",
    "   kk kk",
    "   kk kk",
    "   kk kk",
    "  kkk kkk"
  ], [
    "   gggggg",
    "   gGGGGg",
    "   grrrrrr",
    "   gggggg",
    "    kkkk",
    "  ssssssss",
    " sSSSSSSSs",
    " sSrSSSSSkkkkkk",
    " sSSSSSSSk",
    " sssssssss",
    "  sSSSSSs",
    "  sssssss",
    "   kk  kk",
    "  kk    kk",
    "  kk    kk",
    " kkk   kkk"
  ]] },
  drone: { scale: 3, frames: [[
    "PPPPPPPPPPPPPPPP",
    "       kk",
    "   ssssssssss",
    "   sSSSSSSSSs",
    "    sSSSSrrs",
    "     ssssss",
    "      kkkkkkk"
  ], [
    "    PPPPPPPP",
    "       kk",
    "   ssssssssss",
    "   sSSSSSSSSs",
    "    sSSSSrrs",
    "     ssssss",
    "      kkkkkkk"
  ]] },
  overseer: { scale: 3, frames: [[
    "    vvvv",
    "   vvvvvv",
    "  vvbbbbvv",
    "  vbccccbv",
    "  vbbbbbbv",
    "  vvvvvvvv",
    " vvvvpvvvvv",
    " vvvvpvvvvv",
    " vvvpupvvvv",
    " vvvvpvvvvv",
    "vvvvvpvvvvvv",
    "vvvvvpvvvvvv",
    "cccccccccccc",
    "",
    "   cccccc"
  ], [
    "    vvvv",
    "   vvvvvv",
    "  vvbbbbvv",
    "  vbccccbv",
    "  vbbbbbbv",
    "  vvvvvvvv",
    " vvvvpvvvvv",
    " vvvvpvvvvv",
    " vvvpupvvvv",
    " vvvvpvvvvv",
    "vvvvvpvvvvvv",
    "vvvvvpvvvvvv",
    "cccccccccccc",
    "",
    "  c cccc c"
  ]] },
  watcher: { scale: 3, frames: [[
    "   c c c",
    "  c     c",
    " c  vvv  c",
    "   vuuuv",
    "c  vuwuv  c",
    "   vuuuv",
    " c  vvv  c",
    "  c     c",
    "   c c c"
  ], [
    "    c c",
    " c       c",
    "    vvv",
    "c  vuuuv  c",
    "   vuwuv",
    "c  vuuuv  c",
    "    vvv",
    " c       c",
    "    c c"
  ]] },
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
  const { scale, frames } = SPRITES[name];
  const cols = Math.max(...frames.flat().map((r) => r.length)), rows = Math.max(...frames.map((f) => f.length));
  const g = frames.map((rowsOf, i) => {
    let rects = "";
    rowsOf.forEach((row, y) => {
      for (let x = 0; x < row.length;) {
        const ch = row[x];
        let n = 1;
        while (row[x + n] === ch) n++;
        if (PAL[ch]) rects += `<rect x="${x}" y="${y}" width="${n}" height="1" fill="${PAL[ch]}"/>`;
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
    { art: "scav", speed: [70, 110], ground: true, weight: 3 },
    { art: "warrior", speed: [38, 60], ground: true, weight: 1 }
  ] },
  automatons: { splat: "sparks", units: [
    { art: "trooper", speed: [26, 40], ground: true, weight: 3 },
    { art: "drone", speed: [55, 85], air: true, weight: 1.4 }
  ] },
  illuminate: { splat: "rings", units: [
    { art: "overseer", speed: [20, 32], ground: true, float: true, weight: 2 },
    { art: "watcher", speed: [30, 55], air: true, weight: 2 }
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
