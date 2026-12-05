'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const F = require('../src/engine/ct-format');
const C = require('../src/engine/ct-engine');

const stages = [
  { type: 'swiss', groups: 2, wins: 2, bestOf: 3, roundBestOf: [1, null, 7], start: '2027-02-01', end: '2027-02-03', advance: 4 },
  { type: 'groups', groups: 1, bestOf: 3, roundBestOf: [null, 5], start: '2027-02-04', end: '2027-02-07', advance: 1 }
];
const def = { id: 't1', name: 'Invitational', teams: 8, invited: ['Old Name', 'T11'], stages, rewards: [] };
assert.deepStrictEqual(F.cleanTournaments([def]).errors, []);
assert.deepStrictEqual(F.advances(stages[0], 8), [2, 4, 6]);
assert.deepStrictEqual(F.advances(stages[0], 9), []);
assert.deepStrictEqual(F.advances({ type: 'swiss' }, 4), [2, 3]);
assert(F.cleanTournaments([{ ...def, stages: [{ ...stages[0], advance: 3 }, stages[1]] }]).errors.length);
assert(F.cleanTournaments([{ ...def, invited: Array.from({ length: 9 }, (_, i) => 'T' + i) }]).errors.some((e) => /more invited/.test(e)));
assert.deepStrictEqual(F.cleanTournaments([JSON.parse(JSON.stringify(def))]).tournaments[0].invited, def.invited);
assert.deepStrictEqual(F.cleanTournaments([JSON.parse(JSON.stringify(def))]).tournaments[0].stages[0].roundBestOf, [1, null, 7]);
assert.deepStrictEqual(F.cleanTournaments([{ ...def, stages: [{ ...stages[0], roundBestOf: [1, 4, '7', null] }, stages[1]] }]).tournaments[0].stages[0].roundBestOf, [1, null, 7]);
assert(F.cleanTournaments([{ ...def, excluded: ['Old Name'] }]).errors.some((m) => /both invited and excluded/.test(m)));
assert.strictEqual(F.cleanTournaments([{ ...def, excluded: Array.from({ length: 100 }, (_, i) => 'T' + i) }]).tournaments[0].excluded.length, 100);

const worldRules = {
  checkWorld: (world) => ({ world: { teams: world.teams }, errors: [] }),
  applyWorld: () => ({}), summary: () => ({})
};
F.wrapWorld(worldRules);
const world = { teams: { 'Old Name': { name: 'Renamed' } }, tournaments: [def] };
const checked = worldRules.checkWorld(world).world;
assert.deepStrictEqual(checked.tournaments[0].invited, ['Old Name', 'T11']);
const exclusionWorld = { ...world, tournaments: [{ ...def, invited: ['T11'], excluded: ['Old Name', 'T0', 'T0'] }] };
const exclusionChecked = worldRules.checkWorld(JSON.parse(JSON.stringify(exclusionWorld))).world;
assert.deepStrictEqual(exclusionChecked.tournaments[0].excluded, ['Old Name', 'T0']);
const resultRule = { club: 'Old Name', from: 't2', upTo: 4 };
const earlier = { id: 't2', name: 'Earlier', teams: 8, stages: [{ type: 'groups', groups: 1, start: '2027-01-10', end: '2027-01-11', advance: 1 }], rewards: [] };
const ruleWorld = { ...world, tournaments: [earlier, { ...def, resultExclusions: [resultRule] }] };
const checkedRule = worldRules.checkWorld(JSON.parse(JSON.stringify(ruleWorld)));
assert.deepStrictEqual(checkedRule.errors, []);
assert.deepStrictEqual(checkedRule.world.tournaments[1].resultExclusions, [resultRule]);
assert.strictEqual(worldRules.applyWorld({}, checkedRule.world).customTournaments[1].resultExclusions[0].club, 'Renamed');
const allRule = { from: 't2', upTo: 4 };
const checkedAll = worldRules.checkWorld(JSON.parse(JSON.stringify({ ...world, tournaments: [earlier, { ...def, resultExclusions: [allRule] }] })));
assert.deepStrictEqual(checkedAll.errors, []);
assert.deepStrictEqual(checkedAll.world.tournaments[1].resultExclusions, [allRule]);
assert.deepStrictEqual(worldRules.applyWorld({}, checkedAll.world).customTournaments[1].resultExclusions, [allRule]);
assert(F.cleanTournaments([{ ...def, resultExclusions: [resultRule] }]).errors.some((m) => /not there/.test(m)));
assert(F.cleanTournaments([earlier, { ...def, resultExclusions: [{ ...resultRule, upTo: 9 }] }]).errors.some((m) => /only 8 clubs/.test(m)));
assert(F.cleanTournaments([earlier, { ...def, resultExclusions: [{ ...resultRule, club: '' }] }]).errors.some((m) => /choose a club/.test(m)));
assert(F.cleanTournaments([{ ...earlier, stages: [{ ...earlier.stages[0], end: '2027-02-01' }] }, { ...def, resultExclusions: [resultRule] }]).errors.some((m) => /must end before/.test(m)));
assert.deepStrictEqual(worldRules.applyWorld({}, exclusionChecked).customTournaments[0].excluded, ['Renamed', 'T0']);
assert.deepStrictEqual(exclusionChecked.tournaments[0].excluded, ['Old Name', 'T0']);
assert.deepStrictEqual(checked.tournaments[0].stages[0].roundBestOf, [1, null, 7]);
const applied = worldRules.applyWorld({}, checked);
assert.deepStrictEqual(applied.customTournaments[0].invited, ['Renamed', 'T11']);
assert.deepStrictEqual(checked.tournaments[0].invited, ['Old Name', 'T11']);

let state = {
  currentDate: '2027-01-01', nextId: 1, userTeamId: -5, fixtures: [], inbox: [],
  teams: Array.from({ length: 12 }, (_, i) => ({ id: i, name: i === 10 ? 'Renamed' : 'T' + i, region: 'eu', strength: 100 - i, playerIds: [i * 3, i * 3 + 1, i * 3 + 2], budget: 0 }))
};
const errors = [];
const engine = {
  generateLeague: () => state,
  teamById: (s, id) => s.teams.find((t) => t.id === id),
  playerById: () => null,
  fixtureById: (s, id) => s.fixtures.find((f) => f.id === id),
  simulateFixture: (s, f) => { f.homeWins = (f.bestOf + 1) / 2; f.awayWins = 0; f.played = true; },
  advance: (s) => { const d = new Date(s.currentDate + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); s.currentDate = d.toISOString().slice(0, 10); return { stopped: 'day' }; }
};
C.install(engine, {}, { log: (m) => { if (/failed/.test(m)) errors.push(m); } });
engine.generateLeague({ real: applied });
for (let i = 0; i < 50; i++) {
  engine.advance(state, () => 0.5, 'day');
  if (state.customTournaments.events[0].status === 'live' && !state.reloaded) { state = JSON.parse(JSON.stringify(state)); state.reloaded = true; }
}
const event = state.customTournaments.events[0], swiss = event.stages[0];
assert.deepStrictEqual(errors, []);
assert.strictEqual(event.status, 'done');
assert(state.reloaded, 'a live tournament survives save and load');
assert(event.field.includes(10) && event.field.includes(11), 'invitations take priority over stronger clubs');
assert.strictEqual(event.standings.length, 8);
assert.strictEqual(new Set(swiss.slots.map((x) => x.id)).size, swiss.slots.length);
for (const slot of swiss.slots) {
  assert(swiss.groups[slot.group].includes(slot.teamA));
  assert(slot.teamB === F.BYE || swiss.groups[slot.group].includes(slot.teamB), 'no cross-bracket matches');
  assert.strictEqual(slot.bestOf, [1, 3, 7][slot.r]);
  if (slot.fixtureId != null) assert.strictEqual(state.fixtures.find((f) => f.id === slot.fixtureId).bestOf, slot.bestOf);
}
for (const slot of event.stages[1].slots) assert.strictEqual(slot.bestOf, [3, 5, 3][slot.r]);
for (const group of swiss.groups) assert.strictEqual(event.stages[1].seeds.filter((id) => group.includes(id)).length, 2);
for (const size of [4, 5, 8]) {
  const stage = C.buildStage({}, { type: 'swiss', groups: 2, wins: 3 }, Array.from({ length: size * 2 }, (_, i) => i));
  while (C.swissRound(stage, 3)) {
    for (const slot of stage.slots.filter((x) => x.r === stage.round)) slot.winner = slot.teamA;
    stage.round++;
    assert(stage.round <= 5, 'Swiss rounds finish');
  }
  const order = C.stageOrder({}, stage);
  assert.strictEqual(new Set(order).size, size * 2);
  for (const group of stage.groups) assert.strictEqual(order.slice(0, 4).filter((id) => group.includes(id)).length, 2);
}
const absent = { ...JSON.parse(JSON.stringify(state)), currentDate: '2027-01-30', nextId: 10000, fixtures: [], inbox: [] };
engine.customTournaments.start(absent, [{ ...def, invited: ['Missing'] }], [], []);
engine.customTournaments.step(absent, () => 0.5);
assert(absent.inbox.some((m) => /Missing/.test(m.body)), 'unavailable invitations are reported');

// Excluded clubs cannot take secured, qualifier, circuit, official, ranking or wildcard places.
const fresh = () => ({ ...JSON.parse(JSON.stringify(state)), currentDate: '2027-01-30', nextId: 10000, fixtures: [], inbox: [], events: [], userTeamId: 0 });
const feed = { id: 't2', name: 'Qualifier', teams: 8, stages: [{ type: 'groups', groups: 1, bestOf: 3, start: '2027-01-10', end: '2027-01-11', advance: 1 }], rewards: [] };
const restricted = fresh();
restricted.ranking = { 3: 999 };
restricted.events = [{ stage: 'done', kind: 'open', endDate: '2027-01-25', championId: 2 }];
const restrictedDef = { ...def, invited: [], excluded: ['T0', 'T1', 'T2', 'T3'], mine: true, qualify: [{ from: 't2', places: 2 }], circuit: { from: ['t2'], places: 2 }, official: [{ event: 'open', places: 1 }], ranking: [{ places: 1 }], wildcards: 2 };
engine.customTournaments.start(restricted, [feed, restrictedDef], [], []);
restricted.customTournaments.events.push({ defId: 't2', k: 0, status: 'done', startDate: '2027-01-10', endDate: '2027-01-11', standings: [0, 1, 4, 5].map((teamId, i) => ({ teamId, placement: i + 1, cpoints: 25 - i })) });
engine.customTournaments.step(restricted, () => 0.5);
const restrictedEvent = restricted.customTournaments.events.find((x) => x.defId === 't1');
assert.strictEqual(restrictedEvent.status, 'live');
assert.deepStrictEqual(restrictedEvent.field.slice().sort((a, b) => a - b), [4, 5, 6, 7, 8, 9, 10, 11]);
assert(restricted.inbox.some((m) => /your club is excluded/.test(m.title)));

// Exclusions alone do not replace the original field selection of a base-game replacement.
const native = fresh();
engine.seedEvent = () => {};
const nativeDef = { ...def, replaces: 'open:1:1', invited: [], excluded: ['T0'] };
const original = { kind: 'open', split: 1, index: 1, startDate: '2027-02-01', field: [11, 10, 9, 8, 7, 6, 5, 0] };
engine.customTournaments.start(native, [nativeDef], [], [original]);
engine.customTournaments.step(native, () => 0.5);
const nativeField = native.customTournaments.events[0].field;
assert.deepStrictEqual(nativeField.slice().sort((a, b) => a - b), [1, 5, 6, 7, 8, 9, 10, 11]);
const strongest = fresh();
engine.customTournaments.start(strongest, [{ ...def, invited: [], excluded: ['T0'], limits: { skipTop: 1 } }], [], []);
engine.customTournaments.step(strongest, () => 0.5);
assert(strongest.customTournaments.events[0].field.includes(1), 'excluding the strongest does not exclude the next club too');
const tooFew = fresh();
engine.customTournaments.start(tooFew, [{ ...def, invited: [], excluded: ['T0', 'T1', 'T2', 'T3', 'T4'] }], [], []);
engine.customTournaments.step(tooFew, () => 0.5);
assert(tooFew.customTournaments.events[0].skipped && tooFew.inbox.some((m) => /called off/.test(m.title)), 'not enough eligible clubs is reported');

// Conditional exclusions use the newest completed result, and override both an invitation and the user's secured place.
const runRule = (standings, more = []) => {
  const s = fresh(), ownDef = { ...def, invited: ['T0'], mine: true, resultExclusions: [{ club: 'T0', from: 't2', upTo: 4 }] };
  engine.customTournaments.start(s, [feed, ownDef], [], []);
  s.customTournaments.events.push(...more, { defId: 't2', name: 'Qualifier', k: 0, status: 'done', startDate: '2027-01-10', endDate: '2027-01-11', standings });
  engine.customTournaments.step(s, () => 0.5);
  return s;
};
const exact = runRule([{ teamId: 0, placement: 4 }]);
assert(!exact.customTournaments.events[0].field.includes(0), 'the threshold itself excludes the club');
assert(exact.inbox.some((m) => /finished #4 in Qualifier/.test(m.body)));
assert(runRule([{ teamId: 0, placement: 5 }]).customTournaments.events[0].field.includes(0), 'a worse placing does not exclude it');
assert(runRule([{ teamId: 1, placement: 1 }]).customTournaments.events[0].field.includes(0), 'no placing leaves it eligible');
const newest = { defId: 't2', name: 'Newest', k: 1, status: 'done', startDate: '2027-01-20', endDate: '2027-01-21', standings: [{ teamId: 0, placement: 5 }] };
assert(runRule([{ teamId: 0, placement: 1 }], [newest]).customTournaments.events[0].field.includes(0), 'the most recent edition wins even if event storage is out of order');
const cancelled = { ...newest, skipped: true, standings: [] };
assert(!runRule([{ teamId: 0, placement: 1 }], [cancelled]).customTournaments.events[0].field.includes(0), 'a cancelled edition has no result');
const noEdition = fresh();
engine.customTournaments.start(noEdition, [feed, { ...def, invited: ['T0'], resultExclusions: [{ club: 'T0', from: 't2', upTo: 4 }] }], [], []);
engine.customTournaments.step(noEdition, () => 0.5);
assert(noEdition.customTournaments.events[0].field.includes(0), 'without a previous edition the club remains eligible');
const olderEdition = fresh();
engine.customTournaments.start(olderEdition, [feed, { ...def, invited: ['T0'], resultExclusions: [{ club: 'T0', from: 't2', upTo: 4 }] }], [], []);
olderEdition.customTournaments.events.push({ defId: 't2', name: 'Qualifier', k: 0, status: 'done', startDate: '2025-01-10', endDate: '2025-01-11', standings: [{ teamId: 0, placement: 1 }] });
engine.customTournaments.step(olderEdition, () => 0.5);
assert(!olderEdition.customTournaments.events[0].field.includes(0), 'the latest result is used even when it is more than a year old');

const retained = fresh();
retained.currentDate = '2027-01-01';
engine.customTournaments.start(retained, [feed, { ...def, invited: ['T0'], resultExclusions: [allRule] }], [], []);
const retainedTarget = retained.customTournaments.events.find((e) => e.defId === 't1');
retained.customTournaments.events = [retainedTarget,
  { defId: 't2', name: 'Qualifier', k: 0, status: 'done', endDate: '2022-01-11', standings: [{ teamId: 0, placement: 1 }] },
  ...[1, 2, 3, 4].map((k) => ({ defId: 't2', name: 'Qualifier', k, status: 'done', skipped: true, endDate: (2022 + k) + '-01-11', standings: [] }))
];
engine.customTournaments.step(retained, () => 0.5);
assert(retained.customTournaments.events.some((e) => e.defId === 't2' && e.k === 0), 'the latest result survives cancellation history cleanup');
retained.currentDate = '2027-01-30';
engine.customTournaments.step(retained, () => 0.5);
assert(!retainedTarget.field.includes(0), 'a result still excludes clubs after four cancelled editions');
retained.customTournaments.events.push({ defId: 't2', name: 'Qualifier', k: 5, status: 'done', endDate: '2027-01-11', standings: [{ teamId: 1, placement: 1 }] });
engine.customTournaments.step(retained, () => 0.5);
assert(!retained.customTournaments.events.some((e) => e.defId === 't2' && e.k === 0), 'an obsolete retained result can be pruned');

const delayed = fresh();
delayed.currentDate = '2027-01-01';
const blockerDef = { ...feed, id: 't3', name: 'Other qualifier' };
engine.customTournaments.start(delayed, [feed, blockerDef, { ...def, invited: ['T0'], qualify: [{ from: 't3', places: 1 }], resultExclusions: [allRule] }], [], []);
const delayedTarget = delayed.customTournaments.events.find((e) => e.defId === 't1');
const blocker = {
  id: 300, defId: 't3', name: 'Other qualifier', k: 0, status: 'live', startDate: '2027-01-10', endDate: '2027-01-11', at: 0, field: [0, 1],
  plan: [{ type: 'groups', start: '2027-01-10', end: '2027-01-11', advance: 1 }],
  stages: [{ type: 'groups', seeds: [0, 1], groups: [[0, 1]], round: 0, slots: [{ r: 0, teamA: 0, teamB: 1, fixtureId: 77 }] }]
};
delayed.fixtures.push({ id: 77, homeId: 0, awayId: 1, bestOf: 3, played: false });
delayed.customTournaments.events = [delayedTarget, blocker,
  { defId: 't2', name: 'Qualifier', k: 0, status: 'done', endDate: '2026-01-11', standings: [{ teamId: 0, placement: 1 }] },
  ...[1, 2, 3, 4, 5].map((k) => ({ defId: 't2', name: 'Qualifier', k, status: 'done', endDate: (2027 + k) + '-01-11', standings: [{ teamId: 1, placement: 1 }] }))
];
delayed.currentDate = '2033-01-01';
engine.customTournaments.step(delayed, () => 0.5);
assert.strictEqual(delayedTarget.status, 'pending', 'the target waits for its unfinished qualifier');
assert(delayed.customTournaments.events.some((e) => e.defId === 't2' && e.k === 0), 'a delayed draw retains its latest result before the original start date');
engine.simulateFixture(delayed, delayed.fixtures[0]);
engine.customTournaments.step(delayed, () => 0.5);
engine.customTournaments.step(delayed, () => 0.5);
assert(!delayedTarget.field.includes(0), 'the delayed draw applies the result that preceded its scheduled start');

const allPlaced = fresh();
engine.customTournaments.start(allPlaced, [feed, { ...def, invited: ['T0', 'T1'], mine: true, qualify: [{ from: 't2', places: 4 }], resultExclusions: [allRule] }], [], []);
allPlaced.customTournaments.events.push({ defId: 't2', name: 'Qualifier', k: 0, status: 'done', startDate: '2027-01-10', endDate: '2027-01-11', standings: [0, 1, 2, 3, 4].map((teamId, i) => ({ teamId, placement: i + 1 })) });
engine.customTournaments.step(allPlaced, () => 0.5);
assert.deepStrictEqual(allPlaced.customTournaments.events[0].field.slice().sort((a, b) => a - b), [4, 5, 6, 7, 8, 9, 10, 11], 'all top four clubs are excluded, but fifth and clubs without a result can enter');
assert(allPlaced.inbox.some((m) => /T0 finished #1/.test(m.body) && /T3 finished #4/.test(m.body)));
const legacy = runRule([{ teamId: 0, placement: 4 }, { teamId: 1, placement: 1 }]);
assert(legacy.customTournaments.events[0].field.includes(1), 'older club-specific rules remain club-specific');
const newestAll = fresh();
engine.customTournaments.start(newestAll, [feed, { ...def, invited: ['T0', 'T1'], resultExclusions: [{ from: 't2', upTo: 1 }] }], [], []);
newestAll.customTournaments.events.push(
  { defId: 't2', name: 'Latest', k: 1, status: 'done', endDate: '2027-01-21', standings: [{ teamId: 1, placement: 1 }] },
  { defId: 't2', name: 'Older', k: 0, status: 'done', endDate: '2027-01-11', standings: [{ teamId: 0, placement: 1 }] }
);
engine.customTournaments.step(newestAll, () => 0.5);
assert(newestAll.customTournaments.events[0].field.includes(0) && !newestAll.customTournaments.events[0].field.includes(1), 'all-club rules use only the latest edition');

const waiting = fresh();
waiting.currentDate = '2027-01-01';
const lateFeed = { ...feed, stages: [{ ...feed.stages[0], start: '2027-01-31', end: '2027-01-31' }] };
engine.customTournaments.start(waiting, [lateFeed, { ...def, invited: [], resultExclusions: [allRule] }], [], []);
for (let i = 0; i < 29; i++) engine.advance(waiting, () => 0.5, 'day');
const waitingSource = waiting.customTournaments.events.find((x) => x.defId === 't2');
const waitingTarget = waiting.customTournaments.events.find((x) => x.defId === 't1');
assert.strictEqual(waitingSource.status, 'live');
assert.strictEqual(waitingTarget.status, 'pending', 'draw waits for the earlier tournament to finish');
for (let i = 0; i < 20 && waitingTarget.status === 'pending'; i++) {
  for (const fixture of waiting.fixtures.filter((f) => !f.played)) engine.simulateFixture(waiting, fixture);
  engine.advance(waiting, () => 0.5, 'day');
}
assert.strictEqual(waitingSource.status, 'done');
assert.notStrictEqual(waitingTarget.status, 'pending');
const placing = waitingSource.standings.find((r) => r.teamId === 0).placement;
assert.strictEqual(waitingTarget.field.includes(0), placing > 4);
for (const row of waitingSource.standings) assert.strictEqual(waitingTarget.field.includes(row.teamId), row.placement > 4, 'only clubs outside the top four can enter');

// Labels and overrides match the engine's exact bracket order, including the final fallback.
const ev = {
  seed: (seed) => ({ seed }), winnerOf: (from) => ({ from, take: 'winner' }), loserOf: (from) => ({ from, take: 'loser' }),
  buildGsl: (prefix, bestOf) => [{ id: 'a', bestOf, a: { seed: 0 }, b: { seed: 1 } }, { id: 'b', bestOf, a: { seed: 2 }, b: { seed: 3 } }, { id: 'c', bestOf, a: { seed: 0 }, b: { seed: 1 } }],
  slotDepth: (slots, id) => id === 'c' ? 1 : 0
};
for (const type of ['single', 'double']) {
  const cfg = { type, bestOf: 3, finalBestOf: 7, advance: 1 };
  const seeds = Array.from({ length: 8 }, (_, i) => i);
  const base = C.buildStage(ev, cfg, seeds), labels = F.roundLabels(cfg, seeds.length);
  assert.strictEqual(labels.length, Math.max(...base.slots.map((s) => s.r)) + 1);
  for (const slot of base.slots) {
    if (type === 'double') assert(labels[slot.r].startsWith(slot.stage === 'final' ? 'Grand final' : slot.side === 'upper' ? 'Upper' : 'Lower'));
    assert.strictEqual(slot.bestOf, slot.stage === 'final' ? 7 : 3);
  }
  const overrides = Array(labels.length).fill(null); overrides[0] = 1; overrides[labels.length - 1] = 5;
  const custom = C.buildStage(ev, { ...cfg, roundBestOf: overrides }, seeds);
  for (const slot of custom.slots) assert.strictEqual(slot.bestOf, slot.r === 0 ? 1 : slot.r === labels.length - 1 ? 5 : 3);
}
for (let n = 2; n <= 64; n++) for (const type of ['single', 'double']) {
  for (const advance of F.advances({ type }, n)) {
    const cfg = { type, advance, bestOf: 3 }, labels = F.roundLabels(cfg, n);
    const built = C.buildStage(ev, cfg, Array.from({ length: n }, (_, i) => i));
    assert.strictEqual(labels.length, Math.max(...built.slots.map((s) => s.r)) + 1, type + ' ' + n + ' advance ' + advance);
  }
}
const gslCfg = { type: 'gsl', groupSize: 4, bestOf: 3, advance: 2, roundBestOf: [null, 7] };
assert.deepStrictEqual(F.roundLabels(gslCfg, 4, { 4: 2 }), ['Round 1', 'Round 2']);
assert.deepStrictEqual(C.buildStage(ev, gslCfg, [0, 1, 2, 3]).slots.map((s) => s.bestOf), [3, 3, 7]);

const listeners = {};
const page = {
  window: { __ctFormat: F, __ctGslRounds: { 4: 2, 8: 5 } },
  document: { head: { appendChild() {} }, createElement: () => ({}), getElementById: () => null, querySelector: () => null, activeElement: null, addEventListener: (type, fn) => (listeners[type] = listeners[type] || []).push(fn) },
  wEd: { world: { rosterYear: 2027, teams: { 'Old Name': { name: 'Renamed' } } }, base: [{ id: 'eu', name: 'Europe', teams: [{ name: 'Old Name' }, { name: 'T11' }] }] },
  wTab: 'tournaments', wPick: null,
  worldEdHtml: () => '<div class="wed-tabs"></div><div id="w-status"></div>', wLeftHtml: () => '', wRightHtml: () => '',
  wSaveSoon() {}, render() {}, setTimeout: (fn) => fn(), esc: (s) => String(s).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';')
};
vm.createContext(page);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'ct-editor-ui.js'), 'utf8'), page);
const click = (tn, data = {}) => { for (const fn of listeners.click) fn({ target: { closest: () => ({ dataset: { tn, ...data } }) } }); };
const change = (tnf, value, type = 'select-one') => { for (const fn of listeners.change) fn({ target: { dataset: { tnf }, value: String(value), type, min: '1', max: '64' } }); };
click('new');
change('inviteChoice', 'Old Name'); click('invite-add');
assert.strictEqual(page.wEd.world.tournaments[0].invited[0], 'Old Name');
assert(page.wRightHtml().includes('Renamed'));
click('stage-add'); change('stages.0.type', 'swiss'); change('stages.0.groups', 2, 'number');
assert(page.wRightHtml().includes('Swiss brackets'));
assert.strictEqual(F.cleanTournaments(page.wEd.world.tournaments).tournaments[0].stages[0].groups, 2);
assert(page.wRightHtml().includes('data-tnf="stages.0.roundBestOf.2"'));
change('stages.0.roundBestOf.2', '7');
assert.strictEqual(JSON.stringify(page.wEd.world.tournaments[0].stages[0].roundBestOf), '[null,null,7]');
assert.strictEqual(F.cleanTournaments(page.wEd.world.tournaments).tournaments[0].stages[0].roundBestOf[2], 7);
change('stages.0.roundBestOf.2', '');
assert(!page.wEd.world.tournaments[0].stages[0].roundBestOf, 'returning to default removes the override');
change('stages.1.roundBestOf.1', '7');
assert(page.wRightHtml().includes('data-tnf="stages.1.roundBestOf.1"'));
assert.strictEqual(F.cleanTournaments(page.wEd.world.tournaments).tournaments[0].stages[1].roundBestOf[1], 7);
click('invite-del', { i: '0' });
assert.strictEqual(page.wEd.world.tournaments[0].invited.length, 0);
change('excludeChoice', 'Old Name'); click('exclude-add');
assert.strictEqual(page.wEd.world.tournaments[0].excluded[0], 'Old Name');
assert(page.wRightHtml().includes('Excluded clubs') && page.wRightHtml().includes('Renamed'));
assert.deepStrictEqual(F.cleanTournaments(page.wEd.world.tournaments).tournaments[0].excluded, ['Old Name']);
assert(!page.wRightHtml().split('data-tnf="inviteChoice"')[1].split('</select>')[0].includes('value="Old Name"'), 'an excluded club cannot also be invited');
click('exclude-del', { i: '0' });
assert.strictEqual(page.wEd.world.tournaments[0].excluded.length, 0);
const source = page.wEd.world.tournaments[0];
source.stages[0].start = '2027-01-05'; source.stages[0].end = '2027-01-06';
source.stages[1].start = '2027-01-07'; source.stages[1].end = '2027-01-08';
click('guide'); click('g-step', { i: '4' }); change('excludeChoice', 'Old Name'); click('exclude-add');
const roster = page.wEd.base[0].teams; page.wEd.base[0].teams = [];
assert(!page.wRightHtml().includes('data-tn="result-exclude-add" disabled'), 'adding an all-club rule does not require a club list');
click('result-exclude-add');
page.wEd.base[0].teams = roster;
const guided = page.wEd.world.tournaments[1];
change('resultExclusions.0.upTo', 2, 'number');
assert(!('club' in guided.resultExclusions[0]), 'new result rules apply to every club');
assert.strictEqual(guided.resultExclusions[0].from, source.id);
assert.strictEqual(F.cleanTournaments(page.wEd.world.tournaments).tournaments[1].resultExclusions[0].upTo, 2);
guided.resultExclusions[0].club = 'Old Name';
assert(page.wRightHtml().includes('Older rule: only Renamed') && page.wRightHtml().includes('Apply to all clubs'));
click('result-exclude-all', { i: '0' });
assert(!('club' in guided.resultExclusions[0]), 'an older rule can be converted without losing its other settings');
click('g-step', { i: '7' });
assert(page.wRightHtml().includes('Excluded clubs') && page.wRightHtml().includes('Renamed') && page.wRightHtml().includes('All clubs: top 2'), 'guided review shows excluded clubs and result rules');
click('g-done'); click('pick', { id: source.id }); click('delete'); click('delete');
assert.strictEqual(guided.resultExclusions.length, 0, 'deleting a source removes its dependent rules');
page.wEd.world.tournaments = Array.from({ length: F.MAX.tournaments - 1 }, (_, i) => ({ ...JSON.parse(JSON.stringify(guided)), id: 't' + (i + 1) }));
click('pick', { id: 't1' });
assert(!page.wRightHtml().includes('data-tn="copy" disabled'), 'duplicate is available below the limit');
click('copy');
assert.strictEqual(page.wEd.world.tournaments.length, F.MAX.tournaments);
assert(page.wRightHtml().includes('data-tn="copy" disabled'), 'duplicate is disabled at the limit');
click('copy');
assert.strictEqual(page.wEd.world.tournaments.length, F.MAX.tournaments, 'duplicate cannot add an unsavable tournament');
assert.strictEqual(F.cleanTournaments(page.wEd.world.tournaments).tournaments.length, F.MAX.tournaments);
console.log('ct-invites-swiss ok');
