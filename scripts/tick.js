// The hourly job (.github/workflows/tick.yml). It does two things:
// 1. Saves the board's posts to data/board.json, so visitors read a file from the site
//    instead of GitHub's API, which only allows 60 loads an hour per visitor's network.
// 2. Moves the war sim on (war/sim.js) and saves it to data/war.json for the War tab.
// It reads the same open issues the page does: only RemnantActual's.
"use strict";
const fs = require("fs");
const path = require("path");
const { startWar, advance, view } = require("../war/sim");
const Front = require("../war/front");

const REPO = process.env.GITHUB_REPOSITORY || "RemnantActual/MessageBoard";
const AUTHOR = "RemnantActual";
const ROOT = path.join(__dirname, "..");
const config = JSON.parse(fs.readFileSync(path.join(ROOT, "war/config.json"), "utf8"));
const WAR = /^War \d{4}-\d\d$/;

async function issues() {
  const all = [];
  for (let page = 1; page <= 5; page++) {
    const res = await fetch(`https://api.github.com/repos/${REPO}/issues?state=open&creator=${AUTHOR}&per_page=100&page=${page}`, {
      headers: { Accept: "application/vnd.github.full+json", Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, "User-Agent": "outer-heaven-tick" }
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const batch = await res.json();
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all.filter((i) => !i.pull_request && i.user.login === AUTHOR);
}

// The same rule as the page: an active order's front wins over a Front post.
function frontOf(list) {
  const setting = (i, k) => i.body?.match(new RegExp(`<!-- ${k}: ([^\\n]*?) -->`))?.[1];
  const dueAt = (d) => new Date(d.length > 10 ? d : `${d}T23:59:59`);
  const orders = list.filter((i) => /^\s*order\s*:/i.test(i.title) && (setting(i, "status") ?? "active") === "active" && !(setting(i, "due") && dueAt(setting(i, "due")) <= new Date()));
  const ok = (f) => (["terminids", "automatons", "illuminate"].includes(f) ? f : null);
  const fromOrder = orders.map((i) => ok(setting(i, "front"))).find(Boolean);
  if (fromOrder) return fromOrder;
  const fronts = list.filter((i) => /^\s*front\s*(?::|$)/i.test(i.title)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return fronts.map((i) => ok(setting(i, "front")) ?? ok(i.title.toLowerCase().match(/terminids|automatons|illuminate/)?.[0])).find(Boolean) ?? null;
}

// Every line of every War issue, oldest first. Lines that don't parse are skipped.
function warLog(list) {
  return list.filter((i) => WAR.test(i.title)).sort((a, b) => a.title.localeCompare(b.title))
    .flatMap((i) => (i.body ?? "").split("\n").map((l) => l.trim()).filter((l) => l.startsWith("[")).map((l) => { try { return JSON.parse(l); } catch { return null; } }))
    .filter((l) => Array.isArray(l) && typeof l[0] === "string" && !isNaN(new Date(l[1])))
    .sort((a, b) => new Date(a[1]) - new Date(b[1]));
}

function save(file, data) {
  const target = path.join(ROOT, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(data));
}

// The front-lines war (war/front.js). Its moves are comments on the open "War moves" issue, one move
// per line: ["place", {"node": "G-01", "front": "a", "n": 40}]. Only comments by AUTHOR count, and each
// move's time is when GitHub received the comment, so nobody can backdate a move.
const MOVES = /^War moves$/i;
async function moveComments(issue) {
  const all = [];
  for (let page = 1; page <= 100; page++) {
    const res = await fetch(`https://api.github.com/repos/${REPO}/issues/${issue}/comments?per_page=100&page=${page}`, {
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, "User-Agent": "outer-heaven-tick" }
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const batch = await res.json();
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all.filter((c) => c.user?.login === AUTHOR);
}
function movesFrom(comments) {
  return comments.flatMap((c) => (c.body ?? "").split("\n").map((l) => l.trim()).filter((l) => l.startsWith("[")).map((l) => {
    try { const [type, data] = JSON.parse(l); return typeof type === "string" ? [type, c.created_at, data ?? {}] : null; } catch { return null; }
  }).filter(Boolean));
}
async function frontWar(list, now) {
  const issue = list.find((i) => MOVES.test(i.title.trim()));
  if (!issue) return console.log("No War moves issue.");
  const state = Front.replay(movesFrom(await moveComments(issue.number)), now);
  if (!state) return console.log("No front war has been started.");
  save("data/front-war.json", Front.view(state));
  console.log(`Front war: ${state.war}, ${state.hours} hours run, ${state.rejected.length} moves refused`);
}

async function main() {
  const now = Date.now();
  const list = await issues();
  const keep = (i) => ({ number: i.number, title: i.title, body: i.body, body_html: i.body_html, created_at: i.created_at, user: { login: i.user.login } });
  save("data/board.json", { at: new Date(now).toISOString(), issues: list.filter((i) => !WAR.test(i.title) && !MOVES.test(i.title.trim())).map(keep) });
  await frontWar(list, now);

  // The war: the latest "start" line opens a war; everything after it belongs to that war.
  const log = warLog(list);
  const startAt = log.map((l) => l[0]).lastIndexOf("start");
  if (startAt < 0) return console.log("No war has been started.");
  const start = log[startAt];
  const lines = log.slice(startAt + 1);
  let state = null;
  try { state = JSON.parse(fs.readFileSync(path.join(ROOT, "data/war-state.json"), "utf8")); } catch { /* first run */ }
  if (!state || state.war.started !== new Date(start[1]).toISOString()) state = startWar(config, new Date(start[1]).getTime(), start[2] ?? {});
  advance(state, lines, now, frontOf(list), config);
  save("data/war-state.json", state);
  save("data/war.json", view(state, config));
  console.log(`War ${state.war.id}: ${state.war.status}, clock ${new Date(state.clock).toISOString()}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
