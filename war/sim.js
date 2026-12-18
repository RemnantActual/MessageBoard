// The war sim. Pure functions, no I/O: scripts/tick.js feeds it the war's log and the time, and
// saves what comes back to data/war.json, which the War tab draws. Numbers live in war/config.json.
//
// The log is what CCN writes into the "War YYYY-MM" issues, one JSON array per line:
//   ["start", time, { ends: time | null, until: "date" | "decided" | "standdown" }]
//   ["end", time]                   ["pause", time]          ["resume", time]
//   ["e", time, sector | null, source, amount]   effort: source is order, checkin, token or admin
//   ["set", time, sector, liberation]            an admin puts a sector at a percentage (0 lost, 100 held)
//   ["dispatch", time, text]                     an admin's own line in the feed
//   ["tune", time, { preset?, days?, defendHours?, trendHours?, strengthPerDay?, pace? }]
//                                                an admin changes the war's timings mid-war
// "start" also takes preset and the same timing keys. Chat effort is ["e", time, null, "chat", messages],
// one line an hour from CCN; each line counts up to balance.effort.chatCap messages.
//
// How the war works:
// - Every sector is held (100), lost (0) or contested (in between). Effort raises liberation.
// - The enemy is whichever faction the board's front is set to. It's never named on the page.
//   With no front up, nothing attacks and nothing slips.
// - The enemy is supplied from its command, config.origin. Hostile sectors with a hostile path
//   back to it are supplied: they wear down contested neighbours and launch attacks. Cut off,
//   they launch nothing and slowly collapse back into contested ground.
// - Attacks are defence campaigns: hold the sector by putting in enough effort before time runs out.
// - The enemy's strength climbs a little every day; each sector liberated knocks it back.
// - Each held sector gives a perk (config sectors[].trait). Taking the enemy's command wins the
//   war. It can't be fought for until the sector with the "key" perk is held and the rest of its
//   layer is out of hostile hands.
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
const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const hourOf = (t) => Math.floor(new Date(t).getTime() / HOUR) * HOUR;
// Timings come from a preset (config.presets), with any of its numbers overridden per war.
const TIMING = ["days", "defendHours", "trendHours", "strengthPerDay", "pace"];
const LIMITS = { days: [1, 365], defendHours: [1, 168], trendHours: [1, 168], strengthPerDay: [0, 1], pace: [0.1, 10] };
function cleanTiming(t = {}) {
  const out = {};
  for (const k of TIMING) if (t[k] != null && Number.isFinite(Number(t[k]))) out[k] = clamp(Number(t[k]), ...LIMITS[k]);
  return out;
}
function timing(config, war) {
  const id = config.presets?.[war?.preset] ? war.preset : config.defaultPreset;
  return { preset: id, name: config.presets?.[id]?.name ?? id, ...config.presets?.[id], ...war?.tune };
}
// The balance for this war: hourly enemy rates scale with pace.
function rules(config, war) {
  const T = timing(config, war), B = JSON.parse(JSON.stringify(config.balance));
  B.campaign.hours = T.defendHours ?? B.campaign.hours;
  B.strength.perDay = T.strengthPerDay ?? B.strength.perDay;
  const pace = T.pace ?? 1;
  for (const f of Object.values(B.factions)) { f.regen *= pace; f.spread *= pace; f.strike *= pace; }
  B.cutOff *= pace;
  B.trendHours = T.trendHours ?? 24;
  return B;
}
const status = (lib) => (lib >= 100 ? "held" : lib <= 0 ? "lost" : "contested");

function startWar(config, at, opts = {}) {
  const sectors = {};
  const preset = config.presets?.[opts.preset] ? opts.preset : config.defaultPreset;
  const tune = cleanTiming(opts);
  const days = tune.days ?? config.presets?.[preset]?.days;
  // No end date given: a war "until date" runs for the preset's (or the admin's) number of days.
  const ends = opts.ends ?? ((opts.until ?? "decided") === "date" && days ? new Date(at + days * 24 * HOUR).toISOString() : null);
  for (const s of config.sectors) sectors[s.id] = { lib: s.start === "held" ? 100 : s.start === "lost" ? 0 : s.start };
  return {
    war: { id: `war-${new Date(at).toISOString().slice(0, 13)}`, started: new Date(at).toISOString(), ends, until: opts.until ?? "decided", status: "active", paused: false, preset, tune },
    clock: hourOf(at),
    hostile: false,
    strength: config.balance.strength.start,
    sectors,
    campaigns: [],
    feed: [{ at: new Date(at).toISOString(), kind: "war", text: "A new war has begun. Hold the line." }],
    history: [],
    past: [],
    totals: { effort: 0, order: 0, checkin: 0, token: 0, chat: 0 },
    seen: 0
  };
}

// Everything the rules need to know about the map, worked out once per call.
function world(state, config) {
  const near = Object.fromEntries(config.sectors.map((s) => [s.id, []]));
  for (const [a, b] of config.lanes) { near[a].push(b); near[b].push(a); }
  const info = Object.fromEntries(config.sectors.map((s) => [s.id, s]));
  const st = (id) => status(state.sectors[id].lib);
  const held = (id) => st(id) === "held";
  // A perk counts while its sector is held; numbers from several perks add up.
  const perk = (key) => config.sectors.filter((s) => held(s.id) && s.trait?.effect?.[key]).reduce((t, s) => t + s.trait.effect[key], 0);
  const keySector = config.sectors.find((s) => s.trait?.effect?.key)?.id;
  // Hostile command is the last fight: it opens once the key is held and the rest of its layer
  // is out of hostile hands.
  const originLayer = info[config.origin]?.layer;
  const locked = (id) => id === config.origin && ((keySector && !held(keySector)) || config.sectors.some((s) => s.layer === originLayer && s.id !== id && st(s.id) === "lost"));
  // Hostile sectors with a hostile path back to the enemy's command.
  const supplied = new Set();
  if (st(config.origin) === "lost") {
    const queue = [config.origin];
    supplied.add(config.origin);
    while (queue.length) for (const n of near[queue.shift()]) if (!supplied.has(n) && st(n) === "lost") { supplied.add(n); queue.push(n); }
  }
  return { near, info, st, held, perk, locked, supplied, name: (id) => info[id].name };
}

// Runs every hour from the state's clock up to `now`, applying the log's new lines in their hour.
function advance(state, log, now, front, config) {
  let B = rules(config, state.war);
  const say = (at, kind, text, sector) => state.feed.unshift({ at: new Date(at).toISOString(), kind, text, ...(sector && { sector }) });
  const lines = log.slice(state.seen ?? 0);
  const end = hourOf(now);
  state.strength ??= B.strength.start;
  state.past ??= [];
  const due = (h) => lines.filter((l) => hourOf(l[1]) <= h && !l.done);

  for (let h = state.clock + HOUR; h <= end; h += HOUR) {
    if (state.war.status !== "active") break;
    const r = rng(hash(state.war.id) ^ h);
    const foe = front && B.factions[front];
    let W = world(state, config);

    for (const l of due(h)) {
      l.done = true;
      const [kind, at] = l;
      if (kind === "pause" && !state.war.paused) { state.war.paused = true; say(at, "war", "The war is on hold."); }
      else if (kind === "resume" && state.war.paused) { state.war.paused = false; say(at, "war", "The war resumes."); }
      else if (kind === "end") { state.war.status = "ended"; say(at, "war", "The war has been called."); }
      else if (kind === "dispatch") say(at, "admin", String(l[2]).slice(0, 200));
      else if (kind === "tune" && l[2] && typeof l[2] === "object") {
        if (config.presets?.[l[2].preset]) { state.war.preset = l[2].preset; state.war.tune = {}; }
        state.war.tune = { ...state.war.tune, ...cleanTiming(l[2]) };
        B = rules(config, state.war);
      }
      else if (kind === "set" && state.sectors[l[2]]) {
        const was = W.st(l[2]);
        state.sectors[l[2]].lib = clamp(Number(l[3]));
        const is = status(state.sectors[l[2]].lib);
        if (was !== is) say(at, is === "held" ? "win" : is === "lost" ? "loss" : "fight", `${W.name(l[2])} is ${is === "held" ? "secure" : is === "lost" ? "in hostile hands" : "contested"}.`, l[2]);
      } else if (kind === "e") {
        const [, , sector, source, amount] = l;
        const pts = source === "chat" ? Math.min(Number(amount) || 0, B.effort.chatCap ?? Infinity) : Number(amount) || 0;
        state.totals.effort += pts;
        state.totals[source] ??= 0;
        if (source in state.totals) state.totals[source] += source === "order" || source === "checkin" ? 1 : pts;
        const bonus = 1 + W.perk(source) + W.perk("all");
        applyEffort(state, config, W, sector, source, pts * (B.effort[source] ?? 1) * bonus, foe, say, at);
      }
      W = world(state, config);
    }
    if (state.war.status !== "active") break;

    if (!state.war.paused && foe) {
      const S = state.strength;
      // Contested ground slips back where supplied hostile ground touches it, slower elsewhere.
      const regen = foe.regen * S * Math.max(0.2, 1 + W.perk("enemyRegen"));
      for (const [id, s] of Object.entries(state.sectors)) {
        if (W.st(id) !== "contested") continue;
        // With no supplied hostile ground next to it, the enemy there can't hold: it drifts our way.
        const touching = W.near[id].some((n) => W.supplied.has(n));
        s.lib = clamp(touching ? s.lib - regen : s.lib + B.cutOff * 0.5);
        if (!touching && status(s.lib) === "held") { say(h, "win", `${W.name(id)} is liberated. The enemy there had no supply.`, id); continue; }
        s.peak = Math.max(s.peak ?? 0, s.lib);
        if (s.lib > 0) continue;
        // A push that never got a foothold is just thrown back; ground we really had counts as a loss.
        if (s.peak >= 25) { say(h, "loss", `${W.name(id)} has fallen.`, id); lost(state, B); }
        else say(h, "fight", `The push into ${W.name(id)} was thrown back.`, id);
        s.peak = 0;
      }
      // Cut-off hostile sectors collapse back into contested ground.
      for (const [id, s] of Object.entries(state.sectors)) {
        if (W.st(id) !== "lost" || W.supplied.has(id) || id === config.origin) continue;
        s.lib = clamp(s.lib + B.cutOff);
        if (status(s.lib) === "contested" && s.lib <= B.cutOff) say(h, "fight", `${W.name(id)} is cut off from hostile command. It's crumbling.`, id);
      }
      W = world(state, config);
      // Attacks: from supplied hostile ground into held neighbours, and deep strikes.
      const busy = new Set(state.campaigns.map((c) => c.sector));
      const shielded = (id) => W.perk("shield") > 0 && W.near[id].some((n) => W.info[n].trait?.effect?.shield);
      const attack = (id, deep) => {
        if (busy.has(id) || shielded(id) || state.campaigns.length >= B.campaign.max) return;
        busy.add(id);
        const need = Math.round(B.campaign.need * S * Math.max(0.3, 1 + W.perk("defenceNeed")));
        state.campaigns.push({ sector: id, started: new Date(h).toISOString(), ends: new Date(h + B.campaign.hours * HOUR).toISOString(), need, got: 0, deep: Boolean(deep) });
        say(h, "alert", deep ? `Deep strike on ${W.name(id)}. Defend it.` : `Hostile forces are attacking ${W.name(id)}. Defend it.`, id);
      };
      const spread = foe.spread * S * Math.max(0.1, 1 + W.perk("enemySpread"));
      for (const id of W.supplied) for (const n of W.near[id]) if (W.held(n) && r() < spread) attack(n);
      if (foe.strike && r() < foe.strike * S) {
        const unwitnessed = W.perk("unwitnessed") > 0;
        const targets = Object.keys(state.sectors).filter((id) => id !== config.home && W.held(id) && !(unwitnessed && W.info[id].layer === "record"));
        if (targets.length) attack(targets[Math.floor(r() * targets.length)], true);
      }
      // Campaigns that ran out.
      state.campaigns = state.campaigns.filter((c) => {
        if (new Date(c.ends).getTime() > h) return true;
        const floor = (W.perk("snapshot") ? 60 : B.campaign.failedAt) + W.perk("restore");
        state.sectors[c.sector].lib = Math.min(state.sectors[c.sector].lib, floor);
        say(h, "loss", `The defence of ${W.name(c.sector)} failed. It is contested now.`, c.sector);
        lost(state, B);
        return false;
      });
      // The enemy grows a little every hour.
      state.strength = clamp(state.strength + B.strength.perDay / 24, B.strength.min, B.strength.max);
    }

    // Decided?
    W = world(state, config);
    const all = Object.keys(state.sectors);
    if (W.st(config.home) === "lost") { state.war.status = "lost"; say(h, "war", "Outer Heaven has fallen. The war is lost."); }
    else if (W.held(config.origin) && state.war.until !== "standdown") { state.war.status = "won"; say(h, "war", `${W.name(config.origin)} is taken. Hostile command is broken. The war is won.`); }
    else if (state.war.ends && h >= new Date(state.war.ends).getTime()) { state.war.status = "ended"; say(h, "war", "Time is up. The war is over."); }

    const count = (k) => all.filter((id) => W.st(id) === k).length;
    state.history.push([h, count("held"), count("contested"), count("lost")]);
    state.past.push([h, all.map((id) => Math.round(state.sectors[id].lib * 10) / 10)]);
    state.past = state.past.slice(-(B.trendHours + 1));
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

const lost = (state, B) => { state.strength = clamp(state.strength + B.strength.onLoss, B.strength.min, B.strength.max); };

function applyEffort(state, config, W, sector, source, pts, foe, say, at) {
  const B = config.balance;
  const defence = foe?.defence ?? 1;
  const camp = (id) => state.campaigns.find((c) => c.sector === id);
  const front = (id) => W.near[id].some((n) => W.st(n) !== "lost");
  const fightable = (id) => {
    if (W.locked(id)) return false;
    const st = W.st(id);
    if (st === "contested" || camp(id)) return true;
    // Hostile ground can be taken back from next door, or anywhere with tokens and The Passage.
    return st === "lost" && (front(id) || (source === "token" && W.perk("passage") > 0));
  };
  // Untargeted effort (check-ins) holds the line; taking hostile ground back needs a target.
  const holding = (id) => W.st(id) === "contested" || camp(id);
  const targets = sector && state.sectors[sector] && fightable(sector) ? [sector] : Object.keys(state.sectors).filter((id) => holding(id) && !W.locked(id));
  if (!targets.length) return;
  const share = pts / targets.length;
  for (const id of targets) {
    const c = camp(id);
    if (c) {
      c.got += share;
      if (c.got >= c.need) {
        state.campaigns = state.campaigns.filter((x) => x !== c);
        say(at, "win", `${W.name(id)} held. The attack is beaten back.`, id);
      }
      continue;
    }
    const s = state.sectors[id];
    const was = W.st(id);
    s.lib = clamp(s.lib + share / defence);
    if (was !== "held" && status(s.lib) === "held") {
      const hit = B.strength.onLiberate * (W.perk("origin") ? 2 : 1);
      state.strength = clamp(state.strength + hit, B.strength.min, B.strength.max);
      say(at, "win", `${W.name(id)} is liberated.${W.info[id].trait ? ` ${W.info[id].trait.name} is ours.` : ""}`, id);
    } else if (was === "lost" && status(s.lib) === "contested" && s.lib >= 1) say(at, "fight", `The push into ${W.name(id)} has begun.`, id);
  }
}

// What the page needs, and nothing it shouldn't show: no faction name, only the board's colour.
function view(state, config, extra = {}) {
  const W = world(state, config);
  const ids = config.sectors.map((s) => s.id);
  const T = timing(config, state.war), B = rules(config, state.war);
  const past = state.past ?? [];
  const dayAgo = past[Math.max(0, past.length - 1 - B.trendHours)]?.[1];
  const order = Object.keys(state.sectors);
  return {
    ...extra,
    war: state.war,
    updated: new Date(state.clock).toISOString(),
    strength: Math.round(state.strength * 100),
    timing: { preset: T.name, defendHours: B.campaign.hours, trendHours: B.trendHours, pace: T.pace ?? 1 },
    layers: config.layers,
    home: config.home,
    origin: config.origin,
    lanes: config.lanes,
    sectors: config.sectors.map((s) => {
      const lib = Math.round(state.sectors[s.id].lib * 10) / 10;
      const before = dayAgo?.[order.indexOf(s.id)];
      return {
        id: s.id, name: s.name, layer: s.layer, y: s.y, lib, status: status(lib), lore: s.lore, trait: s.trait && { name: s.trait.name, text: s.trait.text },
        trend: before == null ? 0 : Math.round((lib - before) * 10) / 10,
        supplied: W.supplied.has(s.id), locked: Boolean(W.locked(s.id))
      };
    }),
    campaigns: state.campaigns.map((c) => ({ ...c, got: Math.round(c.got * 10) / 10 })),
    feed: state.feed,
    history: state.history,
    totals: state.totals,
    hostile: Boolean(state.hostile),
    control: Math.round(ids.reduce((t, id) => t + state.sectors[id].lib, 0) / ids.length)
  };
}

module.exports = { startWar, advance, view, status };
