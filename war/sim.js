// The war sim. Pure functions, no I/O: scripts/tick.js feeds it the war's log and the time, and
// saves what comes back to data/war.json, which the War tab draws.
//
// The log is what CCN writes into the "War YYYY-MM" issues, one JSON array per line:
//   ["start", time, { ends: time | null, until: "date" | "decided" | "standdown" }]
//   ["end", time]                   ["pause", time]          ["resume", time]
//   ["e", time, sector | null, source, amount]   effort: source is order, checkin, token or admin
//   ["set", time, sector, liberation]            an admin puts a sector at a percentage (0 lost, 100 held)
//   ["dispatch", time, text]                     an admin's own line in the feed
// Effort with no sector is spread over every sector that's being fought over.
// The enemy is whichever faction the board's front is set to; it's never named on the page.
"use strict";

const HOUR = 3600000;
const HISTORY_MAX = 24 * 90; // hourly points, 90 days
const FEED_MAX = 80;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const clamp = (v) => Math.max(0, Math.min(100, v));
const hourOf = (t) => Math.floor(new Date(t).getTime() / HOUR) * HOUR;

function neighbours(config) {
  const n = Object.fromEntries(config.sectors.map((s) => [s.id, []]));
  for (const [a, b] of config.lanes) { n[a].push(b); n[b].push(a); }
  return n;
}

function startWar(config, at, opts = {}) {
  const sectors = {};
  for (const s of config.sectors) sectors[s.id] = { lib: s.start === "held" ? 100 : s.start === "lost" ? 0 : s.start };
  return {
    war: { id: `war-${new Date(at).toISOString().slice(0, 13)}`, started: new Date(at).toISOString(), ends: opts.ends ?? null, until: opts.until ?? "decided", status: "active", paused: false },
    clock: hourOf(at),
    hostile: false,
    sectors,
    campaigns: [],
    feed: [{ at: new Date(at).toISOString(), kind: "war", text: "A new war has begun. Hold the line." }],
    history: [],
    totals: { effort: 0, order: 0, checkin: 0, token: 0 },
    seen: 0
  };
}

const status = (lib) => (lib >= 100 ? "held" : lib <= 0 ? "lost" : "contested");

// Runs every hour from the state's clock up to `now`, applying the log's new lines in their hour.
function advance(state, log, now, front, config) {
  const B = config.balance;
  const near = neighbours(config);
  const names = Object.fromEntries(config.sectors.map((s) => [s.id, s.name]));
  const say = (at, kind, text) => state.feed.unshift({ at: new Date(at).toISOString(), kind, text });
  const lines = log.slice(state.seen ?? 0);
  const end = hourOf(now);

  // Lines from before the war's clock (a catch-up after downtime) land in the next hour.
  const due = (h) => lines.filter((l) => hourOf(l[1]) <= h && !l.done);

  for (let h = state.clock + HOUR; h <= end; h += HOUR) {
    if (state.war.status !== "active") break;
    const r = rng(hash(state.war.id) ^ h);
    const foe = front && B.factions[front];

    for (const l of due(h)) {
      l.done = true;
      const [kind, at] = l;
      if (kind === "pause" && !state.war.paused) { state.war.paused = true; say(at, "war", "The war is on hold."); }
      else if (kind === "resume" && state.war.paused) { state.war.paused = false; say(at, "war", "The war resumes."); }
      else if (kind === "end") { state.war.status = "ended"; say(at, "war", "The war has been called."); }
      else if (kind === "dispatch") say(at, "admin", String(l[2]).slice(0, 200));
      else if (kind === "set" && state.sectors[l[2]]) {
        const was = status(state.sectors[l[2]].lib);
        state.sectors[l[2]].lib = clamp(Number(l[3]));
        const now2 = status(state.sectors[l[2]].lib);
        if (was !== now2) say(at, now2 === "held" ? "win" : now2 === "lost" ? "loss" : "fight", `${names[l[2]]} is ${now2 === "held" ? "secure" : now2 === "lost" ? "in hostile hands" : "contested"}.`);
      } else if (kind === "e") {
        const [, , sector, source, amount] = l;
        const pts = Number(amount) || 0;
        state.totals.effort += pts;
        if (source in state.totals) state.totals[source] += source === "order" || source === "checkin" ? 1 : pts;
        applyEffort(state, sector, pts * (B.effort[source] ?? 1), foe, near, names, say, at);
      }
    }
    if (state.war.status !== "active") break;

    if (!state.war.paused && foe) {
      // Contested ground slips back, slower where no hostile sector touches it.
      for (const [id, s] of Object.entries(state.sectors)) {
        if (status(s.lib) !== "contested") continue;
        const touching = near[id].some((n) => status(state.sectors[n].lib) === "lost");
        s.lib = clamp(s.lib - foe.regen * (touching ? 1 : B.isolatedRegen));
        if (s.lib <= 0) say(h, "loss", `${names[id]} has fallen.`);
      }
      // Attacks: from hostile ground into held neighbours, and deep strikes anywhere.
      const busy = new Set(state.campaigns.map((c) => c.sector));
      const attack = (id) => {
        if (busy.has(id) || state.campaigns.length >= B.campaign.max) return;
        busy.add(id);
        state.campaigns.push({ sector: id, started: new Date(h).toISOString(), ends: new Date(h + B.campaign.hours * HOUR).toISOString(), need: B.campaign.need, got: 0 });
        say(h, "alert", `Hostile forces are attacking ${names[id]}. Defend it.`);
      };
      for (const [id, s] of Object.entries(state.sectors)) {
        if (status(s.lib) !== "lost") continue;
        for (const n of near[id]) if (status(state.sectors[n].lib) === "held" && r() < foe.spread) attack(n);
      }
      if (foe.strike && r() < foe.strike) {
        const held = Object.keys(state.sectors).filter((id) => id !== config.home && status(state.sectors[id].lib) === "held");
        if (held.length) attack(held[Math.floor(r() * held.length)]);
      }
      // Campaigns that ran out.
      state.campaigns = state.campaigns.filter((c) => {
        if (new Date(c.ends).getTime() > h) return true;
        state.sectors[c.sector].lib = Math.min(state.sectors[c.sector].lib, B.campaign.failedAt);
        say(h, "loss", `The defence of ${names[c.sector]} failed. It is contested now.`);
        return false;
      });
    }

    // Decided?
    const all = Object.entries(state.sectors);
    if (status(state.sectors[config.home].lib) === "lost") { state.war.status = "lost"; say(h, "war", "Outer Heaven has fallen. The war is lost."); }
    else if (all.every(([, s]) => status(s.lib) === "held") && state.war.until !== "standdown") { state.war.status = "won"; say(h, "war", "Every sector is secure. The war is won."); }
    else if (state.war.ends && h >= new Date(state.war.ends).getTime()) { state.war.status = "ended"; say(h, "war", "Time is up. The war is over."); }

    const count = (k) => all.filter(([, s]) => status(s.lib) === k).length;
    state.history.push([h, count("held"), count("contested"), count("lost")]);
    state.clock = h;
  }
  // Only lines that were applied count as seen; later ones wait for their hour.
  const left = lines.findIndex((l) => !l.done);
  state.seen = (state.seen ?? 0) + (left < 0 ? lines.length : left);
  for (const l of lines) delete l.done;
  state.hostile = Boolean(front);
  state.history = state.history.slice(-HISTORY_MAX);
  // Newest first; the same line twice within six hours shows once.
  state.feed.sort((a, b) => b.at.localeCompare(a.at));
  state.feed = state.feed.filter((f, i, all) => !all.slice(i + 1).some((g) => g.text === f.text && new Date(f.at) - new Date(g.at) < 6 * HOUR)).slice(0, FEED_MAX);
  return state;
}

function applyEffort(state, sector, pts, foe, near, names, say, at) {
  const defence = foe?.defence ?? 1;
  const camp = (id) => state.campaigns.find((c) => c.sector === id);
  const fightable = (id) => {
    const st = status(state.sectors[id].lib);
    if (st === "contested" || camp(id)) return true;
    // Hostile ground can be taken back from a sector you hold or are fighting for.
    return st === "lost" && near[id].some((n) => status(state.sectors[n].lib) !== "lost");
  };
  // Untargeted effort (check-ins) holds the line; taking hostile ground back needs a target.
  const holding = (id) => status(state.sectors[id].lib) === "contested" || camp(id);
  let targets = sector && state.sectors[sector] && fightable(sector) ? [sector] : Object.keys(state.sectors).filter(holding);
  if (!targets.length) return;
  const share = pts / targets.length;
  for (const id of targets) {
    const c = camp(id);
    if (c) {
      c.got += share;
      if (c.got >= c.need) {
        state.campaigns = state.campaigns.filter((x) => x !== c);
        say(at, "win", `${names[id]} held. The attack is beaten back.`);
      }
      continue;
    }
    const s = state.sectors[id];
    const was = status(s.lib);
    s.lib = clamp(s.lib + share / defence);
    if (was !== "held" && status(s.lib) === "held") say(at, "win", `${names[id]} is liberated.`);
    else if (was === "lost" && status(s.lib) === "contested") say(at, "fight", `The push into ${names[id]} has begun.`);
  }
}

// What the page needs, and nothing it shouldn't show: no faction name, only the board's colour.
function view(state, config, extra = {}) {
  return {
    ...extra,
    war: state.war,
    updated: new Date(state.clock).toISOString(),
    layers: config.layers,
    home: config.home,
    lanes: config.lanes,
    sectors: config.sectors.map((s) => ({ id: s.id, name: s.name, layer: s.layer, y: s.y, lib: Math.round(state.sectors[s.id].lib * 10) / 10, status: status(state.sectors[s.id].lib) })),
    campaigns: state.campaigns.map((c) => ({ ...c, got: Math.round(c.got * 10) / 10 })),
    feed: state.feed,
    history: state.history,
    totals: state.totals,
    hostile: Boolean(state.hostile)
  };
}

module.exports = { startWar, advance, view, status };
