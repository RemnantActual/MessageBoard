const W=require('./front.js'); const assert=require('assert');
const T0=Date.parse('2026-12-01T00:00:00Z'), H=3600000, at=(h)=>new Date(T0+h*H).toISOString();
const N=W.GRAPH.nodes, ADJ=W.GRAPH.adj;
// edge node in front a's region (north)
const e=N.findIndex(n=>n.k===6 && W.angDiff(n.deg,0)<20); const en=N[e].name;
let moves=[["start",at(0),{}],["place",at(0.5),{node:en,front:"a",n:40}]];
let s=W.replay(moves,T0+10*H+1); // 10 hours * 40*0.25 = 100 HP -> lost at hour 10
console.log('edge',en,'own',s.own[e],s.of[e],'hp',s.hp[e],'feed0',s.feed[0].text);
assert.equal(s.of[e],'a');
// players: earn and send at it to take it back: need 40 troops push + 40 hits
moves.push(["earn",at(11),{kind:"order"}],["earn",at(11),{kind:"chat",count:30}],["send",at(11.5),{node:en,n:100}]);
s=W.replay(moves,T0+12*H); console.log('pool',s.troops,'own',s.own[e],'|',s.feed.slice(0,3).map(f=>f.text).join(' / '));
assert.equal(s.own[e],'u'); assert.equal(s.troops,25+90-80);
// bought troops land in the pool and say so in the feed
{ const b=W.replay([["start",at(0)],["earn",at(1),{kind:"buy",n:100,by:"123"}],["earn",at(1),{kind:"buy",n:0}]],T0+2*H); assert.equal(b.troops,100); assert.equal(b.feed[0].text,'+100 troops to the player pool (bought).'); assert.equal(b.rejected.length,1); assert.equal(W.view(b).nodes[0].name,W.GRAPH.nodes[0].name); console.log('buy', b.feed[0].text, '| view name', W.view(b).nodes[0].name); }
// rejected: send at unreachable inner node
moves.push(["send",at(12),{node:"A-01",n:5}],["place",at(12),{node:"A-01",front:"a",n:5}],["bogus",at(12)],["send",at(12),{node:"Z-99",n:1}]);
s=W.replay(moves,T0+13*H); console.log('rejected',s.rejected.map(r=>r.move+': '+r.why));
assert.equal(s.rejected.length,4);
// regen only while troops sit: enemy node at 50 with garrison heals 1/h
moves.push(["own",at(13),{node:en,front:"a"}],["hp",at(13),{node:en,hp:50}]);
s=W.replay(moves,T0+18*H); console.log('no garrison hp',s.hp[e]); assert.equal(s.hp[e],50);
moves.push(["troops",at(18),{node:en,n:10}]); s=W.replay(moves,T0+23*H); console.log('garrison hp',s.hp[e],'bank',W.spare(s,'a'),s.total.a); assert.equal(s.hp[e],55);
// pause stops the clock
moves.push(["pause",at(23)]); s=W.replay(moves,T0+40*H); assert.equal(s.hp[e],55); moves.push(["resume",at(40)]);
// fronts: add, off, remove
moves.push(["front",at(41),{id:"b",name:"Iron Tide",color:"#ff4d4d",dir:180}],["front",at(41),{id:"a",on:false}]);
s=W.replay(moves,T0+42*H); console.log('fronts',s.fronts.map(f=>f.id+':'+f.on).join(' '),'a held',s.own.filter((o,i)=>s.of[i]==='a').length,'|',s.feed[0].text);
moves.push(["unfront",at(42),{id:"a"}]); s=W.replay(moves,T0+43*H); assert.deepEqual(s.fronts.map(f=>f.id),['b']);
// orders: hold a node, enemy takes it -> failed
const p=N.findIndex(n=>n.k===6 && W.angDiff(n.deg,180)<20);
moves.push(["order",at(43),{node:N[p].name}],["place",at(43),{node:N[p].name,front:"b",n:100}]);
s=W.replay(moves,T0+48*H); console.log('order',s.orders, s.feed.slice(0,3).map(f=>f.text));
// order of same-time moves keeps log order; moves after now ignored
s=W.replay([["start",at(0)],["earn",at(1),{kind:"checkin"}],["earn",at(5),{kind:"checkin"}]],T0+2*H); assert.equal(s.troops,15);
// view is JSON-able and small
const v=JSON.stringify(W.view(s)); console.log('view bytes',v.length);
console.log('ALL OK');
// view says where players can send and how many it takes
{ const g=W.GRAPH, e=g.nodes.findIndex((n)=>n.name==="G-01"), nb=g.adj[e].find((j)=>j!==g.hq);
  const r=W.replay([["start",at(0)],["own",at(0),{node:"G-01",front:"a"}],["hp",at(0),{node:"G-01",hp:50}],["troops",at(0),{node:"G-01",n:4}]],T0+30*60e3), vw=W.view(r);
  assert.equal(vw.nodes[e].send,true); assert.equal(vw.nodes[e].need,4+20); assert.equal(vw.nodes[g.hq].send,false); assert.equal(vw.nodes[nb].need,0);
  console.log('send/need', vw.nodes[e], vw.nodes.filter((n)=>n.send).length); }
console.log('ALL OK (send)');
