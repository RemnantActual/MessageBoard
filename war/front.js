// The front-lines war: the rules, with no I/O. The same file runs in the page (window.FrontWar) and
// in scripts/tick.js (require), so both always agree on what a move does.
//
// The war is a list of moves, oldest first. replay(moves, now) plays them all from the last "start"
// and runs the clock to now, so the saved state can always be rebuilt from the log.
// A move is [type, time, data]. time is when GitHub received it (the comment's created_at), never a
// time the sender claims. Moves that break the rules are skipped and listed in state.rejected.
//
//   ["start", t, { level?, fronts?, sample? }]       a new war; the board starts empty
//   ["end", t]  ["pause", t]  ["resume", t]
//   ["earn", t, { kind: "checkin"|"order"|"chat", count? }]   player activity, from CCN
//   ["earn", t, { kind: "buy", n, by? }]              troops a player bought, from CCN
//   ["send", t, { node, n, by? }]                     players send troops from the pool at a node
//   ["place", t, { node, front, n }]                  admin: a front moves banked troops onto a node; onto another
//                                                     front's node next to its own, that's an attack (see BATTLE)
//   ["pull", t, { node, n, front? }]                  admin: troops off a node, back to their bank; front = the attackers
//   ["order", t, { node }]                            admin: add or remove a node from the major order
//   ["clearorders", t]
//   ["own", t, { node, front: id|null }]              admin, edit board: set a node's owner
//   ["troops", t, { node, n }]                        admin, edit board: add (or remove, n < 0) troops
//   ["hp", t, { node, hp }]                           admin, edit board: set a node's health
//   ["pool", t, { n }]  ["bank", t, { front, n }]     admin: add to (or take from) the pool or a bank
//   ["front", t, { id, name?, color?, dir?, span?, on?, shield? }]   admin: add a front or change one;
//                                                     shield: players can't attack its nodes (they can still clear their own)
//   ["unfront", t, { id }]                            admin: remove a front for good
//   ["say", t, { text }]                              admin: a line in the war log
// node is a node's name, like "G-01", or "Core Systems".
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make();
  else root.FrontWar = make();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const HOUR = 3600000;
  const LEVEL = { Easy: 0.6, Normal: 1, Hard: 1.6 };
  const FRONT_TROOPS = 700; // troops each front has for the whole war (times the level)
  const EARN = { checkin: 15, order: 25, chat: 3 }; // troops each bit of player activity adds to the pool
  const BUY_MAX = 100000; // most troops one purchase can add
  const DRAIN = 0.25; // health a player node loses per hour for each enemy troop on it
  const HIT = 2.5; // health an enemy node loses for each player troop that gets through
  const REGEN = 1; // health a node gets back per hour, only while its owner's troops sit on it and nothing hurts it
  // Front against front: attackers sit on the other front's node and a battle is rolled every hour until the
  // node falls (health 0) or the attackers are all knocked back to their bank. Each side's luck is 0.5 to 1.5,
  // rolled from the war's start time, the hour and the node, so every replay rolls the same.
  const BATTLE = {
    hit: 0.5, // health off the node per attacking troop per hour (times luck)
    kill: 0.08, // defenders knocked back per attacking troop per hour (times luck)
    guard: 4, // the node fights back like this many extra defenders
    back: 0.1 // attackers knocked back per defender (and guard) per hour (times luck)
  };
  const FEED_MAX = 60, REJECT_MAX = 20;
  const PALETTE = ["#ffb22e", "#ff4d4d", "#b48cff", "#1ff2ff", "#ff2fe0", "#ffe14a", "#ff8a3d", "#c7cfe0"];
  const DEFAULT_FRONTS = [{ id: "a", name: "Front 1", color: "#ffb22e", dir: 0, span: 90 }];

  // The map: 7 rings of nodes around Core Systems. Seeded, so every copy draws the same map.
  const P = (deg, r) => { const a = ((deg - 90) * Math.PI) / 180; return [500 + Math.cos(a) * r, 500 + Math.sin(a) * r]; };
  const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  const GRAPH = (() => {
    let seed = 9;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const nodes = [], rings = [], RADII = [100, 152, 204, 256, 308, 360, 412];
    RADII.forEach((R, k) => {
      const n = Math.round((2 * Math.PI * R) / 60), ring = [];
      for (let i = 0; i < n; i++) {
        const deg = (((i + 0.5 + (rnd() - 0.5) * 0.55) / n) * 360 + 360) % 360, r = R + (rnd() - 0.5) * 24;
        const [x, y] = P(deg, r);
        ring.push(nodes.push({ x, y, r, deg, k }) - 1);
      }
      rings.push(ring);
    });
    const edges = new Set(), link = (a, b) => edges.add(a < b ? `${a}-${b}` : `${b}-${a}`);
    const d2 = (a, b) => (nodes[a].x - nodes[b].x) ** 2 + (nodes[a].y - nodes[b].y) ** 2;
    rings.forEach((ring, k) => ring.forEach((id, i) => {
      if (rnd() < 0.55) link(id, ring[(i + 1) % ring.length]);
      if (k > 0) {
        const near = rings[k - 1].slice().sort((a, b) => d2(id, a) - d2(id, b));
        link(id, near[0]);
        if (rnd() < 0.22) link(id, near[1]);
      }
    }));
    const hq = nodes.push({ x: 500, y: 500, r: 0, deg: 0, k: -1, hq: true }) - 1;
    rings[0].forEach((id) => link(hq, id));
    const list = [...edges].map((e) => e.split("-").map(Number));
    const adj = nodes.map(() => []);
    for (const [a, b] of list) { adj[a].push(b); adj[b].push(a); }
    rings.forEach((ring, k) => ring.slice().sort((a, b) => nodes[a].deg - nodes[b].deg).forEach((id, i) => { nodes[id].name = `${"ABCDEFG"[k]}-${String(i + 1).padStart(2, "0")}`; }));
    nodes[hq].name = "Core Systems";
    return { nodes, edges: list, adj, hq, radii: RADII };
  })();
  const N = GRAPH.nodes, ADJ = GRAPH.adj, HQ = GRAPH.hq;
  const BY_NAME = Object.fromEntries(N.map((n, i) => [n.name.toLowerCase(), i]));
  BY_NAME["outer heaven"] = HQ; // the centre's old name, so older moves and commands still work
  const nodeOf = (v) => (Number.isInteger(v) && v >= 0 && v < N.length ? v : BY_NAME[String(v ?? "").trim().toLowerCase()]);

  // ---- reading the state ----
  const on = (s) => s.fronts.filter((f) => f.on !== false);
  const ids = (s) => on(s).map((f) => f.id);
  const frontById = (s, id) => s.fronts.find((f) => f.id === id);
  const name = (s, id) => frontById(s, id)?.name ?? "the enemy";
  const regionOf = (fronts, i) => {
    if (N[i].hq) return null;
    let best = null, bd = 999;
    for (const f of fronts) { if (f.on === false) continue; const d = angDiff(N[i].deg, f.dir); if (d <= f.span / 2 && d < bd) { best = f.id; bd = d; } }
    return best;
  };
  const spare = (s, f) => (s.total[f] ?? 0) - s.them.reduce((a, v, i) => a + (s.tf[i] === f ? v : 0), 0) - s.atk.reduce((a, v, i) => a + (s.af[i] === f ? v : 0), 0);
  // fronts that can attack another front's node: one with ground next to it, if no other front is attacking it
  const attackersFor = (s, i) => (s.own[i] !== "f" ? [] : ids(s).filter((f) => f !== s.of[i] && (s.af[i] == null || s.af[i] === f) && ADJ[i].some((j) => s.own[j] === "f" && s.of[j] === f)));
  const touching = (s, i) => s.own[i] === "f" && ADJ[i].some((j) => s.own[j] === "u");
  const edge = (i) => N[i].k === 6;
  const live = (s) => s.war === "on" && !s.paused;
  const rate = (s, i) => (s.own[i] === "u" ? s.them[i] * DRAIN : 0);
  const heals = (s, i) => s.own[i] === "f" && s.them[i] > 0 && !s.atk[i];
  // where players can send: an enemy node next to ours, or one of ours that is under attack or hurt
  const shielded = (s, i) => s.own[i] === "f" && frontById(s, s.of[i])?.shield === true;
  const canSend = (s, i) => i != null && ((touching(s, i) && !shielded(s, i)) || (s.own[i] === "u" && (s.them[i] > 0 || s.hp[i] < 100)));
  // which fronts can put troops on a node: an enemy node's owner; for a player node, any front next to it,
  // and on the outer edge the front whose region it is (any front, in the gaps between regions)
  const frontsFor = (s, i) => {
    if (i == null) return [];
    if (s.own[i] === "f") return [s.of[i], ...attackersFor(s, i)];
    if (s.them[i]) return [s.tf[i]];
    const near = new Set(ADJ[i].filter((j) => s.own[j] === "f").map((j) => s.of[j]));
    if (edge(i)) { const r = regionOf(s.fronts, i); (r ? [r] : ids(s)).forEach((f) => near.add(f)); }
    return ids(s).filter((f) => near.has(f));
  };

  // ---- changing it ----
  const say = (s, kind, text) => { s.feed.unshift({ at: s.now, kind, text }); s.feed.length = Math.min(s.feed.length, FEED_MAX); };
  const reject = (s, move, why) => { s.rejected.unshift({ at: s.now, move: move[0], why }); s.rejected.length = Math.min(s.rejected.length, REJECT_MAX); };

  function blank(t, opts = {}) {
    const level = LEVEL[opts.level] ? opts.level : "Normal";
    const fronts = (Array.isArray(opts.fronts) && opts.fronts.length ? opts.fronts : DEFAULT_FRONTS).map(cleanFront).filter(Boolean);
    const s = {
      war: "on", paused: false, started: t, level, now: t, hours: 0, nextHour: t + HOUR,
      own: N.map(() => "u"), of: N.map(() => null), hp: N.map(() => 100), them: N.map(() => 0), tf: N.map(() => null),
      atk: N.map(() => 0), af: N.map(() => null), bat: N.map(() => null), // front-v-front: attackers, their front, the battle so far
      fronts, total: Object.fromEntries(fronts.map((f) => [f.id, Math.round(FRONT_TROOPS * LEVEL[level])])),
      troops: 0, orders: [], feed: [], rejected: [], stats: { earned: 0, sent: 0, taken: 0, lost: 0 }
    };
    say(s, "war", "A new war has begun.");
    return s;
  }
  function cleanFront(f) {
    if (!f || typeof f !== "object" || !/^[a-z0-9_-]{1,12}$/i.test(String(f.id ?? ""))) return null;
    return {
      id: String(f.id), name: String(f.name ?? "Front").slice(0, 28) || "Front",
      color: /^#[0-9a-f]{6}$/i.test(f.color ?? "") ? f.color.toLowerCase() : PALETTE[0],
      dir: (((Math.round(Number(f.dir) || 0)) % 360) + 360) % 360,
      span: Math.min(150, Math.max(30, Math.round(Number(f.span) || 90))), on: f.on !== false, shield: f.shield === true
    };
  }
  function settle(s, i, kind, state, text) {
    const o = s.orders.find((x) => x.node === i && x.kind === kind && x.state === "open");
    if (!o) return;
    o.state = state; say(s, state === "done" ? "win" : "loss", text);
    if (!s.orders.some((x) => x.state === "open")) {
      const all = s.orders.every((x) => x.state === "done");
      say(s, all ? "win" : "loss", all ? "Major order complete." : "Major order over: not every objective was met.");
    }
  }
  function capture(s, i) {
    const f = s.of[i]; s.own[i] = "u"; s.of[i] = null; s.them[i] = 0; s.tf[i] = null; s.hp[i] = 100; s.stats.taken++; endBattle(s, i);
    say(s, "win", `Players took ${N[i].name} from ${name(s, f)}.`);
    settle(s, i, "take", "done", `Objective done: players took ${N[i].name}.`);
  }
  const endBattle = (s, i) => { s.atk[i] = 0; s.af[i] = null; s.bat[i] = null; };
  // a number from 0 to 1, the same on every replay for this war, hour, node and draw
  function roll(s, i, k) {
    let h = (Math.imul(s.started / 1000 | 0, 2654435761) ^ Math.imul(s.hours + 1, 40503) ^ Math.imul(i + 1, 2246822519) ^ Math.imul(k + 1, 3266489917)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 2246822507) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0; h = (h ^ (h >>> 16)) >>> 0;
    return h / 4294967296;
  }
  function battle(s, i) {
    const A = s.af[i], D = s.of[i], b = (s.bat[i] ??= { hours: 0, lostA: 0, lostD: 0, hp0: s.hp[i] });
    const la = 0.5 + roll(s, i, 0), ld = 0.5 + roll(s, i, 1), a = s.atk[i], d = s.them[i];
    const kd = Math.min(d, Math.round(a * BATTLE.kill * la)), ka = Math.min(a, Math.round((d + BATTLE.guard) * BATTLE.back * ld));
    s.hp[i] = Math.max(0, Math.round((s.hp[i] - a * BATTLE.hit * la) * 10) / 10);
    s.them[i] -= kd; s.atk[i] -= ka; b.hours++; b.lostA += ka; b.lostD += kd;
    const where = N[i].name;
    if (s.hp[i] <= 0) {
      const left = s.atk[i];
      s.of[i] = A; s.them[i] = left; s.tf[i] = A; s.hp[i] = 100; endBattle(s, i);
      say(s, "clash", `${name(s, A)} took ${where} from ${name(s, D)} after ${b.hours}h of fighting. ${left} of its troops hold it.`);
      return;
    }
    if (!s.atk[i]) {
      endBattle(s, i);
      say(s, "clash", `${name(s, A)}'s attack on ${where} failed after ${b.hours}h. ${name(s, D)} held it, but lost ${b.lostD} troop${b.lostD === 1 ? "" : "s"} there and it's down to ${Math.ceil(s.hp[i])} HP${b.hp0 > s.hp[i] ? ` from ${Math.ceil(b.hp0)}` : ""}.`);
    }
  }
  function hour(s) {
    s.hours++;
    for (let i = 0; i < N.length; i++) if (s.atk[i] > 0 && s.own[i] === "f") battle(s, i);
    for (let i = 0; i < N.length; i++) {
      const r = rate(s, i);
      if (r > 0) s.hp[i] = Math.max(0, s.hp[i] - r);
      else if (heals(s, i)) s.hp[i] = Math.min(100, s.hp[i] + REGEN);
      if (s.hp[i] > 0 || s.own[i] !== "u") continue;
      const f = s.tf[i]; s.own[i] = "f"; s.of[i] = f; s.hp[i] = 100; s.stats.lost++; // their troops stay on it
      say(s, "loss", `${name(s, f)} took ${N[i].name}.`);
      settle(s, i, "hold", "failed", `Objective failed: ${N[i].name} was lost.`);
    }
  }
  // run the clock: every whole hour since the last one, while the war is on and not paused
  function runTo(s, t) {
    while (s.nextHour <= t) {
      s.now = s.nextHour;
      if (live(s)) hour(s);
      s.nextHour += HOUR;
    }
    s.now = Math.max(s.now, t);
  }
  function setFrontOff(s, id) {
    const all = N.map((n, i) => i), held = all.filter((i) => s.own[i] === "f" && s.of[i] === id), out = all.filter((i) => s.them[i] && s.tf[i] === id);
    for (const i of held) { s.own[i] = "u"; s.of[i] = null; s.hp[i] = 100; }
    for (const i of new Set([...held, ...out])) { s.them[i] = 0; s.tf[i] = null; }
    for (const i of all) if (held.includes(i) || s.af[i] === id) endBattle(s, i);
    s.orders = s.orders.filter((o) => !held.includes(o.node) && !out.includes(o.node));
    return held.length;
  }

  const int = (v) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : NaN);
  // apply one move at its time; returns a reason when it is refused
  function apply(s, move) {
    const [type, , d = {}] = move;
    const needLive = ["send", "place", "pull", "earn"];
    if (s.war !== "on" && type !== "start") return "No war is running.";
    if (needLive.includes(type) && s.paused) return "The war is paused.";
    const i = "node" in d ? nodeOf(d.node) : null;
    if ("node" in d && i == null) return `No node called ${d.node}.`;
    const n = int(d.n);
    switch (type) {
      case "end": s.war = "off"; say(s, "war", "The war is over."); return;
      case "pause": s.paused = true; say(s, "war", "The war is paused."); return;
      case "resume": s.paused = false; say(s, "war", "The war is back on."); return;
      case "earn": {
        if (d.kind === "buy") {
          const n2 = int(d.n);
          if (!(n2 >= 1 && n2 <= BUY_MAX)) return `Buy 1 to ${BUY_MAX} troops.`;
          s.troops += n2; s.stats.earned += n2;
          say(s, "earn", `+${n2} troops to the player pool (bought).`);
          return;
        }
        if (!EARN[d.kind]) return "Unknown activity.";
        const count = d.kind === "chat" ? Math.min(Math.max(int(d.count) || 1, 1), 500) : 1, add = EARN[d.kind] * count;
        s.troops += add; s.stats.earned += add;
        say(s, "earn", `+${add} troops to the player pool (${{ checkin: "a check-in", order: "an order done", chat: count > 1 ? `${count} chat messages` : "chat" }[d.kind]}).`);
        return;
      }
      case "send": {
        if (!(n >= 1)) return "Send at least 1 troop.";
        if (shielded(s, i)) return `${N[i].name} belongs to ${name(s, s.of[i])}, which can't be attacked.`;
        if (!canSend(s, i)) return `${N[i].name} can't be reached from our lines.`;
        if (s.troops < n) return `The pool has only ${s.troops} troops.`;
        s.troops -= n;
        const f = s.tf[i], k = Math.min(n, s.them[i]), rest = n - k;
        s.them[i] -= k;
        if (!s.them[i] && s.own[i] === "u") s.tf[i] = null;
        const parts = k ? [`${k} enemy troops pushed back to ${name(s, f)}'s bank`] : [];
        const room = s.own[i] === "f" ? s.hp[i] : 100 - s.hp[i], used = Math.min(rest, Math.ceil(room / HIT)), dmg = Math.min(room, used * HIT);
        if (dmg) { s.hp[i] += s.own[i] === "f" ? -dmg : dmg; parts.push(`${Math.round(dmg * 10) / 10} health ${s.own[i] === "f" ? "off" : "repaired"}`); }
        if (rest > used) { s.troops += rest - used; parts.push(`${rest - used} not needed, back in the pool`); }
        s.stats.sent += n - Math.max(0, rest - used);
        say(s, "fight", `Players sent ${n} troops at ${N[i].name}${parts.length ? `: ${parts.join(", ")}` : ""}.`);
        if (s.own[i] === "f" && s.hp[i] <= 0) capture(s, i);
        return;
      }
      case "place": {
        if (!(n >= 1)) return "Place at least 1 troop.";
        if (!frontsFor(s, i).includes(d.front)) return `${name(s, d.front)} can't reach ${N[i].name}.`;
        if (spare(s, d.front) < n) return `${name(s, d.front)} has only ${spare(s, d.front)} troops banked.`;
        if (s.own[i] === "f" && s.of[i] !== d.front) {
          const more = s.atk[i] > 0; s.atk[i] += n; s.af[i] = d.front;
          say(s, "clash", more ? `${name(s, d.front)} sent ${n} more troops into the fight for ${N[i].name}.` : `${name(s, d.front)} attacked ${N[i].name} (${name(s, s.of[i])}) with ${n} troops.`);
          return;
        }
        s.them[i] += n; s.tf[i] = d.front;
        say(s, "alert", s.own[i] === "u" ? `${name(s, d.front)} moved ${n} troops onto ${N[i].name}.` : `${name(s, d.front)} reinforced ${N[i].name} with ${n} troops.`);
        return;
      }
      case "pull": {
        if (!(n >= 1)) return "Pull at least 1 troop.";
        if (d.front != null && d.front === s.af[i]) {
          const k = Math.min(n, s.atk[i]); s.atk[i] -= k;
          if (!s.atk[i]) endBattle(s, i);
          say(s, "clash", s.atk[i] ? `${name(s, d.front)} pulled ${k} attackers back from ${N[i].name}.` : `${name(s, d.front)} called off its attack on ${N[i].name}.`);
          return;
        }
        if (!s.them[i]) return `No enemy troops on ${N[i].name}.`;
        const f = s.tf[i], k = Math.min(n, s.them[i]); s.them[i] -= k;
        if (!s.them[i] && s.own[i] === "u") s.tf[i] = null;
        say(s, "fight", `${name(s, f)} pulled ${k} troops off ${N[i].name}.`);
        return;
      }
      case "order": {
        const o = s.orders.find((x) => x.node === i && x.state === "open");
        if (o) { s.orders = s.orders.filter((x) => x !== o); say(s, "war", `${N[i].name} taken off the major order.`); return; }
        s.orders = [...s.orders.filter((x) => x.state === "open"), { node: i, kind: s.own[i] === "f" ? "take" : "hold", state: "open" }];
        say(s, "order", s.own[i] === "f" ? `Major order: take ${N[i].name} (${name(s, s.of[i])}).` : `Major order: hold ${N[i].name}.`);
        return;
      }
      case "clearorders": s.orders = []; say(s, "war", "Major order cleared."); return;
      case "own": {
        if (d.front != null && !ids(s).includes(d.front)) return "No such front.";
        s.them[i] = 0; s.tf[i] = null; s.hp[i] = 100; endBattle(s, i);
        if (d.front != null && i !== HQ) { s.own[i] = "f"; s.of[i] = d.front; } else { s.own[i] = "u"; s.of[i] = null; }
        return;
      }
      case "troops": {
        // the front's total moves with them, so its bank stays the same
        if (!Number.isFinite(n) || !n) return "Give a number of troops.";
        const f = s.own[i] === "f" ? s.of[i] : s.tf[i] || d.front || frontsFor(s, i)[0] || regionOf(s.fronts, i) || ids(s)[0];
        if (!f || !ids(s).includes(f)) return "No front to give troops to.";
        if (s.own[i] === "u" && s.them[i] && s.tf[i] !== f) return "Another front's troops are already there.";
        const k = Math.max(-s.them[i], n);
        s.them[i] += k; s.total[f] += k; s.tf[i] = s.them[i] || s.own[i] === "f" ? f : null;
        return;
      }
      case "hp": { const h = Number(d.hp); if (!(h >= 1 && h <= 100)) return "Health is 1 to 100."; s.hp[i] = Math.round(h * 10) / 10; return; }
      case "pool": if (!Number.isFinite(n)) return "Give a number."; s.troops = Math.max(0, s.troops + n); return;
      case "bank": {
        if (!frontById(s, d.front) || !Number.isFinite(n)) return "No such front.";
        s.total[d.front] = Math.max(s.total[d.front] - spare(s, d.front), s.total[d.front] + n);
        return;
      }
      case "front": {
        const had = frontById(s, d.id);
        const next = cleanFront({ ...(had || { name: `Front ${s.fronts.length + 1}`, color: PALETTE[s.fronts.length % PALETTE.length], dir: 0, span: 90 }), ...d, on: "on" in d ? d.on : had ? had.on : true });
        if (!next) return "A front needs an id of letters and numbers.";
        if (had && "shield" in d && !!had.shield !== next.shield) say(s, "war", next.shield ? `${next.name} can't be attacked by players now.` : `Players can attack ${next.name} again.`);
        if (!had) { s.fronts.push(next); s.total[next.id] = Math.round(FRONT_TROOPS * LEVEL[s.level]); say(s, "war", `${next.name} joined the war.`); return; }
        if (had.on && !next.on) { const k = setFrontOff(s, had.id); say(s, "war", k ? `${had.name} left the war. ${k === 1 ? "Its node" : `Its ${k} nodes`} went back to the players.` : `${had.name} left the war.`); }
        else if (!had.on && next.on) say(s, "war", `${next.name} joined the war.`);
        Object.assign(had, next);
        return;
      }
      case "unfront": {
        const f = frontById(s, d.id); if (!f) return "No such front.";
        if (f.on) setFrontOff(s, f.id);
        s.fronts = s.fronts.filter((x) => x !== f); delete s.total[f.id];
        say(s, "war", `${f.name} left the war.`);
        return;
      }
      case "say": { const text = String(d.text ?? "").trim().slice(0, 280); if (!text) return "Nothing to say."; say(s, "admin", text); return; }
      default: return "Unknown move.";
    }
  }

  const time = (m) => new Date(m[1]).getTime();
  // Play the moves from the last "start" and run the clock to now. Returns null when no war was ever started.
  function replay(moves, now = Date.now()) {
    const list = moves.filter((m) => Array.isArray(m) && typeof m[0] === "string" && Number.isFinite(time(m))).map((m, k) => [m, k])
      .sort((a, b) => time(a[0]) - time(b[0]) || a[1] - b[1]).map(([m]) => m);
    const from = list.map((m) => m[0]).lastIndexOf("start");
    if (from < 0) return null;
    const s = blank(time(list[from]), list[from][2] || {});
    for (const m of list.slice(from + 1)) {
      if (time(m) > now) break;
      runTo(s, time(m));
      const why = apply(s, m);
      if (why) reject(s, m, why);
    }
    runTo(s, now);
    return s;
  }

  // what the page needs, small enough to save as JSON
  function view(s) {
    const open = s.orders.filter((o) => o.state === "open");
    return {
      war: s.war, paused: s.paused, started: new Date(s.started).toISOString(), at: new Date(s.now).toISOString(), nextHour: new Date(s.nextHour).toISOString(),
      level: s.level, hours: s.hours, troops: s.troops, fronts: s.fronts,
      banks: Object.fromEntries(s.fronts.map((f) => [f.id, { total: s.total[f.id], spare: spare(s, f.id) }])),
      // send: players can send troops there now; need: troops to take it (theirs) or clear and fully repair it (ours)
      nodes: N.map((n, i) => ({ name: n.name, own: s.own[i] === "f" ? s.of[i] : "us", hp: s.hp[i], them: s.them[i], tf: s.tf[i], atk: s.atk[i], af: s.af[i], send: canSend(s, i), need: s.them[i] + Math.ceil((s.own[i] === "f" ? s.hp[i] : 100 - s.hp[i]) / HIT) })),
      orders: s.orders.map((o) => ({ node: N[o.node].name, kind: o.kind, state: o.state })), openOrders: open.length,
      feed: s.feed.map((f) => ({ ...f, at: new Date(f.at).toISOString() })), rejected: s.rejected.map((r) => ({ ...r, at: new Date(r.at).toISOString() })),
      stats: s.stats
    };
  }

  return { HOUR, LEVEL, FRONT_TROOPS, EARN, DRAIN, HIT, REGEN, BATTLE, attackersFor, shielded, PALETTE, GRAPH, P, angDiff, nodeOf, regionOf, spare, canSend, frontsFor, replay, view, blank, apply, runTo };
});
