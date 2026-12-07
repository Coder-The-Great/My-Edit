'use strict';
// The hybrid 8-club bracket: upper quarter-finals (seeds 1-4) and lower round 1 (seeds 5-8), then lower quarter-finals, semi-finals and a grand final.
const assert = require('assert');
const E = require('../src/engine/ct-engine');
const F = require('../src/engine/ct-format');

const ev = { seed: (i) => ({ seed: i }), winnerOf: (id) => ({ from: id, take: 'winner' }), loserOf: (id) => ({ from: id, take: 'loser' }) };
const st = E.buildStage(ev, { type: 'hybrid', bestOf: 5, finalBestOf: 7, advance: 1 }, [1, 2, 3, 4, 5, 6, 7, 8]);
const [ub1, ub2, lb1, lb2, lq1, lq2, sf1, sf2, gf] = st.slots;

assert.strictEqual(st.slots.length, 9);
assert.deepStrictEqual(st.slots.map((s) => s.r), [0, 0, 0, 0, 1, 1, 2, 2, 3]);
assert.deepStrictEqual(st.slots.map((s) => s.side), ['upper', 'upper', 'lower', 'lower', 'lower', 'lower', 'upper', 'upper', 'upper']);
assert.deepStrictEqual([ub1.a.seed, ub1.b.seed, ub2.a.seed, ub2.b.seed], [0, 3, 1, 2]);
assert.deepStrictEqual([lb1.a.seed, lb1.b.seed, lb2.a.seed, lb2.b.seed], [4, 7, 5, 6]);
assert.deepStrictEqual([lq1.a, lq1.b], [{ from: ub1.id, take: 'loser' }, { from: lb1.id, take: 'winner' }]);
assert.deepStrictEqual([sf1.a, sf1.b], [{ from: ub1.id, take: 'winner' }, { from: lq2.id, take: 'winner' }]);
assert.deepStrictEqual([sf2.a, sf2.b], [{ from: ub2.id, take: 'winner' }, { from: lq1.id, take: 'winner' }]);
assert.strictEqual(gf.stage, 'final');
assert.strictEqual(gf.bestOf, 7);
assert.deepStrictEqual(F.advances({ type: 'hybrid' }, 8), [1]);
assert.deepStrictEqual(F.advances({ type: 'hybrid' }, 16), []);
assert.strictEqual(F.roundLabels({ type: 'hybrid', advance: 1 }, 8).length, 4);
console.log('ct-hybrid ok');
