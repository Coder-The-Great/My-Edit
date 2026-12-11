'use strict';
const assert = require('assert');
const path = require('path');
const APP = path.join(__dirname, '..', '..', 'app_extracted');
const real = require(path.join(APP, 'data', 'rlcs-2027.json'));
const rules = require(path.join(APP, 'engine', 'world.js'));
const engine = require(path.join(APP, 'engine', 'league.js'));
require('../src/engine/btier-world').wrapWorld(rules);
require('../src/engine/btier-state').wrapEngine(engine, { events: require(path.join(APP, 'engine', 'events.js')), u64: true });

const ctx = { base: real, bases: { 2027: real }, reserved: new Set(), nations: new Set(), fixedAbbrevs: {} };
const [a, b, c] = real.regions[0].teams;
const refs = (t) => t.players.map((p) => 'r:' + t.name + '|' + p.name);
const world = rules.blankWorld('rosters', 2027);
world.rosters[a.name] = refs(a).concat(refs(b).slice(0, 2));
world.rosters[b.name] = [];
world.rosters[c.name] = refs(c).slice(1);
world.releasedPlayers = [refs(c)[0]];
world.removedPlayers = [refs(b)[2]];
const checked = rules.checkWorld(world, ctx);
assert.deepStrictEqual(checked.errors, []);
assert.strictEqual(checked.world.rosters[a.name].length, 5);
assert.deepStrictEqual(checked.world.rosters[b.name], []);
assert.deepStrictEqual(checked.world.removedPlayers, world.removedPlayers);
assert.deepStrictEqual(checked.world.releasedPlayers, world.releasedPlayers);

const applied = rules.applyWorld(real, checked.world, { players: [] });
assert.deepStrictEqual(applied.worldRemovedNames, [b.players[2].name]);
assert(applied.customFreeAgents.some((p) => p.name === c.players[0].name), 'released base player becomes a free agent');
let seed = 41;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const state = engine.generateLeague({ teamName: a.name, real: applied, startDate: engine.careerStartFor(2027), calendar: 'rlcs', economy: 'real' }, rand);
const team = (name) => state.teams.find((t) => t.name === name);
assert.strictEqual(team(a.name).playerIds.length, 5, 'five-player squad is not enlarged by the game');
assert.strictEqual(team(b.name).playerIds.length, 3, 'empty squad signs free agents');
assert(!state.players.some((p) => p.name === b.players[2].name), 'deleted base player is absent');
assert(state.players.some((p) => p.name === c.players[0].name && p.teamId === -1), 'released player remains a free agent');
assert(team(b.name).playerIds.every((id) => engine.playerById(state, id).teamId === team(b.name).id));
assert.doesNotThrow(() => engine.advance(state, rand, 'day'));
const fixture = { id: -100, homeId: team(b.name).id, awayId: team(c.name).id, date: state.currentDate, bestOf: 5, played: false, scorerIds: [], assistIds: [], games: [] };
assert.doesNotThrow(() => engine.simulateFixture(state, fixture, rand));

const invalid = { ...world, rosters: { ...world.rosters, [a.name]: refs(a).concat(refs(b)) } };
assert(rules.checkWorld(invalid, ctx).errors.some((e) => e.includes('at most 5')));
const market = { players: [{ handle: 'World Free Agent', rating: 60 }] };
const marketWorld = rules.blankWorld('market', 2027);
marketWorld.removedPlayers = ['f:World Free Agent'];
const marketChecked = rules.checkWorld(marketWorld, { ...ctx, market });
assert.deepStrictEqual(marketChecked.errors, []);
assert.deepStrictEqual(rules.applyWorld(real, marketChecked.world, market).worldRemovedNames, ['World Free Agent']);
{
  const { install } = require('../src/engine/world-rosters');
  const mock = {
    generateLeague: () => ({ teams: [{ id: 1, name: 'Other', playerIds: [1], lineup: [1] }], players: [{ id: 1, name: 'Shared', teamId: 1 }, { id: 2, name: 'Shared', teamId: -1 }] }),
    advance: () => ({ stopped: 'day' }),
    makeCustomPlayer() {}
  };
  install(mock);
  const s = mock.generateLeague({ real: { worldRemovedNames: ['Shared'], regions: [] } });
  assert.deepStrictEqual(s.players.map((p) => p.id), [1], 'removing a free agent does not delete a signed namesake');
}

const bt = require('../src/engine/btier-loader').flatten(require('../src/engine/btier-loader').loadRaw()).find((t) => t.homeRegion === 'eu');
const bw = rules.blankWorld('tier b', 2027);
bw.rosters[bt.name] = [];
const bc = rules.checkWorld(bw, ctx);
assert.deepStrictEqual(bc.errors, []);
const ba = rules.applyWorld(real, bc.world, { players: [] });
assert(ba.tierBWorld.regions.find((r) => r.id === 'eu').teams.some((t) => t.name === bt.name && t.players.length === 0));
const normalTierB = require(path.join(__dirname, '..', 'src', 'engine', 'btier-state')).tierBRegions(ba).regions.find((r) => r.id === 'eu_b').teams.find((t) => t.name === bt.name);
assert(normalTierB && normalTierB.players.length === 0 && Number.isFinite(normalTierB.strength), 'normal Tier B careers retain an empty edited squad');
const bs = engine.generateLeague({ teamName: a.name, real: ba, startDate: engine.careerStartFor(2027), calendar: 'rlcs', economy: 'real' }, rand);
assert.strictEqual(bs.teams.find((t) => t.name === bt.name).playerIds.length, 3, 'empty edited Tier B squad is retained and filled');

{
  const { install } = require('../src/engine/world-rosters');
  const mock = {
    generateLeague: () => ({ teams: [{ id: 1, name: 'Empty', playerIds: [], lineup: [] }], players: [] }),
    advance: () => ({ stopped: 'day' }),
    makeCustomPlayer: (p, opts) => ({ ...p, id: opts.id, teamId: opts.teamId, custom: true })
  };
  install(mock);
  const s = mock.generateLeague({ real: { worldRosterEdits: ['Empty'], regions: [{ teams: [{ name: 'Empty', players: [] }] }] } });
  assert.strictEqual(s.teams[0].playerIds.length, 3, 'a shortage generates enough free agents');
  assert.strictEqual(new Set(s.players.map((p) => p.name)).size, 3);
  s.players[0].retired = true;
  mock.advance(s);
  assert.strictEqual(s.players.filter((p) => !p.retired && p.teamId === 1).length, 3, 'later shortages are filled too');
}
{
  const { install } = require('../src/engine/world-rosters');
  let days = 0;
  const mock = {
    generateLeague: () => ({ teams: [{ id: 1, name: 'Empty', playerIds: [], lineup: [] }], players: [] }),
    advance(s) {
      days++;
      if (days === 1) s.players[0].retired = true;
      if (days === 2) assert.strictEqual(s.players.filter((p) => !p.retired && p.teamId === 1).length, 3);
      return { stopped: days === 2 ? 'matchday' : 'day' };
    },
    makeCustomPlayer: (p, opts) => ({ ...p, id: opts.id, teamId: opts.teamId })
  };
  install(mock);
  const s = mock.generateLeague({ real: { worldRosterEdits: ['Empty'], regions: [{ teams: [{ name: 'Empty', players: [] }] }] } });
  assert.strictEqual(mock.advance(s, () => 0.5, 'next').stopped, 'matchday');
  assert.strictEqual(days, 2, 'fast simulation fills shortages between days');
}
console.log('world rosters ok');
