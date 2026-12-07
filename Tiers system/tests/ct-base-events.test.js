'use strict';
const assert = require('assert');
const F = require('../src/engine/ct-format');
const CT = require('../src/engine/ct-engine');

const replacement = (id, replaces) => ({
  id, name: 'Replacement ' + id, teams: 16, repeat: true, replaces,
  mine: false, defending: 0, qualify: [], circuit: null, official: [], ranking: [], regions: [], wildcards: 0,
  limits: { skipTop: 0, orgless: 'any' },
  stages: [
    { type: 'gsl', bestOf: 3, groupSize: 8, start: '2026-12-01', end: '2026-12-02', advance: 8 },
    { type: 'double', bestOf: 3, finalBestOf: 5, start: '2026-12-03', end: '2026-12-05', advance: 1 }
  ],
  rewards: [{ upTo: 1, prize: 1000, points: 15 }, { upTo: 16, prize: 100, points: 1 }],
  awards: []
});
const plan = () => F.BASE_EVENTS.map((key, i) => {
  const [kind, split, index] = key.split(':');
  return { id: 1000 + i, kind, split: Number(split), index: Number(index), name: key, startDate: '2026-11-14', endDate: '2026-11-16', stage: 'pending', slots: [], standings: [] };
});

assert.strictEqual(F.baseEventKey({ kind: 'open', split: 1, index: 1 }), 'open:1:1');
assert.strictEqual(F.baseEventKey('unknown:1:1'), null);
assert.deepStrictEqual(F.cleanDisabledBaseEvents(['open:1:1', 'open:1:1', 'invalid']), ['open:1:1']);

const def = replacement('t1', 'open:1:1');
assert.strictEqual(F.cleanTournaments([def]).valid[0].replaces, 'open:1:1');
assert(F.cleanTournaments([def, replacement('t2', 'open:1:1')]).errors.some((m) => /only one replacement/.test(m)));

const rules = {
  checkWorld(world) { return { world: { name: world.name }, errors: [] }; },
  applyWorld(real) { return { ...real }; },
  summary() { return {}; }
};
F.wrapWorld(rules);
const world = { name: 'Test', tournaments: [def], disabledBaseTournaments: ['major:2:2', 'bad'] };
world.tournaments[0].colour = '#AB12CD';
world.baseTournamentColours = { 'open:1:1': '#123abc', 'major:2:2': 'red', invalid: '#abcdef' };
const checked = rules.checkWorld(world);
assert.deepStrictEqual(checked.world.disabledBaseTournaments, ['major:2:2']);
assert.strictEqual(checked.world.tournaments[0].replaces, 'open:1:1');
assert.strictEqual(checked.world.tournaments[0].colour, '#ab12cd');
assert.deepStrictEqual(checked.world.baseTournamentColours, { 'open:1:1': '#123abc' });
const applied = rules.applyWorld({}, checked.world);
assert.deepStrictEqual(applied.disabledBaseTournaments, ['major:2:2', 'open:1:1']);
assert.strictEqual(applied.customTournaments[0].replaces, 'open:1:1');
assert.strictEqual(applied.customTournaments[0].colour, '#ab12cd');
assert.deepStrictEqual(applied.baseTournamentColours, { 'open:1:1': '#123abc' });

const ev = { buildSeasonPlan() { return plan(); } };
const engine = {
  generateLeague(config) {
    return { currentDate: '2026-11-12', nextId: 2000, fixtures: [], events: ev.buildSeasonPlan(), teams: [], players: [], ranking: {}, splitRanking: {}, userTeamId: 1, real: config.real };
  },
  advance(state) { state.events = ev.buildSeasonPlan(); return { stopped: 'day' }; },
  startNextSeason(state) { state.events = ev.buildSeasonPlan(); return state; }
};
CT.install(engine, ev);
const career = engine.generateLeague({ real: { disabledBaseTournaments: ['major:2:2'], customTournaments: [def] } });
assert(!career.events.some((e) => F.baseEventKey(e) === 'open:1:1' || F.baseEventKey(e) === 'major:2:2'));
assert.strictEqual(career.baseTournaments.nativeEvents.length, 2, 'the original plan is retained to seed replacement fields');
assert(career.customTournaments.events.some((e) => e.defId === 't1'));

engine.advance(career, Math.random, 'day');
assert(!career.events.some((e) => F.baseEventKey(e) === 'open:1:1' || F.baseEventKey(e) === 'major:2:2'), 'disabled events stay absent after a season-plan rebuild');
engine.startNextSeason(career);
assert(!career.events.some((e) => F.baseEventKey(e) === 'open:1:1' || F.baseEventKey(e) === 'major:2:2'), 'direct season starts use the same world settings');

const vanilla = engine.generateLeague({ real: {} });
assert.strictEqual(vanilla.events.length, F.BASE_EVENTS.length, 'other careers keep every base event');
assert(!vanilla.baseTournaments, 'unmodified careers do not gain replacement state');

const calendarEngine = {
  transferWindow(s) { return s.events.map((e) => e.kind); },
  seasonComplete(s) { return s.events.every((e) => e.stage === 'done'); },
  advance(s) { assert(s.events.length && s.events.every((e) => e.skipped)); throw new Error('test failure'); }
};
CT.installCalendar(calendarEngine);
const emptyCalendar = { currentDate: '2026-11-15', season: 1, events: [], baseTournaments: { season: 1, nativeEvents: plan() } };
assert(calendarEngine.transferWindow(emptyCalendar).includes('open'), 'the game sees the retained original calendar');
assert.strictEqual(calendarEngine.seasonComplete(emptyCalendar), false, 'the season stays open before the original end');
assert.throws(() => calendarEngine.advance(emptyCalendar), /test failure/);
assert.deepStrictEqual(emptyCalendar.events, [], 'the playable calendar is restored even if the game throws');
assert(emptyCalendar.baseTournaments.nativeEvents.every((e) => e.stage === 'pending'), 'the original plans are not modified');
emptyCalendar.currentDate = '2026-11-16';
emptyCalendar.customTournaments = { events: [{ status: 'live', startDate: '2026-11-15' }] };
assert.strictEqual(calendarEngine.seasonComplete(emptyCalendar), false, 'an unfinished tournament holds the current season open');
emptyCalendar.customTournaments.events[0].status = 'done';
assert.strictEqual(calendarEngine.seasonComplete(emptyCalendar), true, 'the season can finish when its tournaments finish');
emptyCalendar.events = [{ kind: 'open', stage: 'pending' }];
assert.deepStrictEqual(calendarEngine.transferWindow(emptyCalendar), ['open'], 'a nonempty official calendar is unchanged');
{
  const defs = Array.from({ length: 200 }, (_, i) => {
    const t = replacement('t' + (i + 1), 'open:1:1');
    delete t.replaces;
    return t;
  });
  const checked = rules.checkWorld({ name: 'Large world', tournaments: defs });
  assert.deepStrictEqual(checked.errors, []);
  assert.strictEqual(checked.world.tournaments.length, 200);
  const imported = rules.checkWorld(JSON.parse(JSON.stringify(checked.world)));
  const playable = rules.applyWorld({}, imported.world);
  assert.strictEqual(playable.customTournaments.length, 200, 'all 200 events survive world save and apply');
  const large = engine.generateLeague({ real: playable });
  assert.strictEqual(large.customTournaments.events.length, 200, 'all 200 events are planned in a career');
  assert(F.cleanTournaments(defs.concat(defs[0])).errors.some((m) => /at most 200/.test(m)), 'over-limit imports report the limit');
}
console.log('ct-base-events ok');
