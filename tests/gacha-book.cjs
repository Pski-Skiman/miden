const assert=require('node:assert/strict'),G=require('../app/studio/gacha.js');
const r=G.createRunner(G.DEFAULT_POOL,{mode:'book',seed:1});
const s=r.snapshot();s.counters=[0,0,0,9,1,49];
const forced=G.createRunner(G.DEFAULT_POOL,{mode:'book',snapshot:s});
assert.equal(forced.draw(1)[0].rarity,'SSS');assert.deepEqual(forced.counters,[0,0,0,9,1,0]);
assert.equal(forced.draw(1)[0].rarity,'S');assert.deepEqual(forced.counters,[0,0,0,0,1,0]);
const generic=G.createRunner(G.DEFAULT_POOL,{seed:1}),gs=generic.snapshot();gs.counters=[0,0,0,9,1,49];
const gr=G.createRunner(G.DEFAULT_POOL,{snapshot:gs});gr.draw(1);assert.deepEqual(gr.counters,[0,0,0,10,2,0]);
r.draw(733);const snapshot=JSON.parse(JSON.stringify(r.snapshot())),restored=G.createRunner(G.DEFAULT_POOL,{mode:'book',snapshot});
assert.deepEqual(r.draw(500),restored.draw(500));assert.deepEqual(r.counters,restored.counters);
assert.throws(()=>G.createRunner(G.DEFAULT_POOL,{snapshot}));
// Explicit rank wins even if authored weights differ from rarity ordering.
const changed=G.DEFAULT_POOL.map(p=>({...p,rate:p.id==='S'?0.1:p.rate}));const cr=G.createRunner(changed,{mode:'book',seed:5}),cs=cr.snapshot();cs.counters=[0,0,0,9,24,49];
assert.equal(G.createRunner(changed,{mode:'book',snapshot:cs}).draw(1)[0].rarity,'SSS');
console.log('book gacha: simultaneous pity, freeze, generic compatibility, durable RNG continuation, rank passed');
