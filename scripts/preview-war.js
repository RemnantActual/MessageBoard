// Makes a sample war for previewing the War tab: two weeks of made-up activity against the bots.
// node scripts/preview-war.js [out]  (default data/war.json). Not used by the live site.
"use strict";
const fs = require("fs");
const path = require("path");
const { startWar, advance, view, status } = require("../war/sim");
const config = JSON.parse(fs.readFileSync(path.join(__dirname, "../war/config.json"), "utf8"));
const out = process.argv[2] || path.join(__dirname, "../data/war.json");
const preset = process.argv[3] || "standard";

let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const H = 3600000;
const t0 = Date.UTC(2026, 11, 5, 18);
// Two thirds of the way in (at most 13 days), so the war is still on.
const days = config.presets?.[preset]?.days ?? 28;
const now = t0 + Math.min(13 * 24, Math.round(days * 16)) * H + 5 * H;
const log = [["start", new Date(t0).toISOString(), { until: "date", preset }]];
const state = startWar(config, t0, log[0][2]);

// Activity: check-ins most days, a few order completions on the order's target, token deployments.
const targets = ["hallway-of-lights", "lusitania-wreck", "hurtbreak-wonderland", "genesis-tower"];
for (let h = t0 + H; h <= now; h += H) {
  const day = Math.floor((h - t0) / (24 * H));
  const hour = new Date(h).getUTCHours();
  const evening = hour >= 0 && hour <= 5; // US evenings, in UTC
  const iso = new Date(h + Math.floor(rand() * 50) * 60000).toISOString();
  if (rand() < (evening ? 0.5 : 0.12)) log.push(["e", iso, null, "checkin", 1]);
  if (rand() < (evening ? 0.35 : 0.05)) log.push(["e", iso, targets[Math.min(3, Math.floor(day / 4))], "order", 1]);
  if (rand() < (evening ? 0.15 : 0.02)) log.push(["e", iso, Object.keys(state.sectors)[Math.floor(rand() * 16)], "token", 1 + Math.floor(rand() * 5)]);
  // Chat: CCN's hourly count of messages, busier in the evening.
  const chat = Math.floor(rand() * (evening ? 40 : 8));
  if (chat) log.push(["e", new Date(h).toISOString(), null, "chat", chat]);
  if (day === 6 && hour === 20 && !log.some((l) => l[0] === "dispatch")) log.push(["dispatch", iso, "Council: double check-in effort this weekend."]);
}
log.sort((a, b) => a[1].localeCompare(b[1]));

// Hour by hour, as the hourly job would.
for (let h = t0 + H; h <= now; h += H) advance(state, log, h, "automatons", config);
// A sample major order, as scripts/tick.js would read it from the active Order post.
const order = { title: "#12", task: "Push into Genesis Tower: complete the Heaven Trials directive and post proof in #orders.", reward: "40 Bits + 2 Shards", due: new Date(now + 31 * H).toISOString(), sector: "genesis-tower", done: 9, goal: 20 };
const v = view(state, config, { preview: true, order });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(v));
const c = (k) => v.sectors.filter((s) => s.status === k).length;
console.log(`held ${c("held")} contested ${c("contested")} lost ${c("lost")} campaigns ${v.campaigns.length} status ${v.war.status} feed ${v.feed.length} bytes ${fs.statSync(out).size}`);
console.log(v.sectors.map((s) => `${s.name}: ${s.status} ${s.lib}`).join("\n"));
console.log(v.feed.slice(0, 12).map((f) => `${f.at.slice(5, 16)} ${f.kind}: ${f.text}`).join("\n"));
