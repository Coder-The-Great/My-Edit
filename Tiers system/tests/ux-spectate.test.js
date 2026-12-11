'use strict';

const assert = require('assert');
const { test } = require('node:test');
const { install } = require('../src/engine/ux-spectate');

function makeEngine() {
  const teams = [
    { id: 1, playerIds: [11, 12, 13] },
    { id: 2, playerIds: [21, 22, 23] },
    { id: 3, playerIds: [31, 32, 33] }
  ];
  const engine = {
    placeBet() { return { ok: true }; },
    teamById(_state, id) { return teams.find((team) => team.id === id) || null; },
    lineupFor(_state, team) { return team ? team.playerIds.slice(0, 3) : []; },
    userLineup(state) { return engine.teamById(state, state.userTeamId).playerIds.slice(0, 3); },
    userSideId(state, fixture) {
      return fixture && (fixture.homeId === state.userTeamId || fixture.awayId === state.userTeamId) ? state.userTeamId : null;
    },
    sideLineup(state) { return engine.userLineup(state); },
    advance(state) {
      const fixture = state.fixtures.find((item) => item.homeId === state.userTeamId);
      return fixture ? { stopped: 'matchday', fixtureId: fixture.id } : { stopped: 'day' };
    },
    nextUserSeries(state) { return engine.advance(state); },
    applyUserResult(_state, fixture) {
      fixture.played = true;
      return { seriesOver: true };
    },
    simulateFixture(_state, fixture) { fixture.played = true; },
    simulateNextGame(_state, fixture) { fixture.played = true; }
  };
  install(engine);
  return engine;
}

function stateWithFixture(homeId = 2, awayId = 3) {
  return {
    userTeamId: 1,
    fixtures: [{ id: 90, homeId, awayId, date: '2027-01-02', played: false }]
  };
}

test('only queues an unplayed 3v3 fixture between other clubs', () => {
  const engine = makeEngine(), state = stateWithFixture();
  const queued = engine.placeBet(state, 'uxwatch:' + JSON.stringify({ a: 'watch', fixtureId: 90 }));
  assert.strictEqual(queued.ok, true);
  assert.strictEqual(state.uxWatchFixtureId, 90);

  const ownFixture = stateWithFixture(1, 3).fixtures[0];
  state.fixtures = [ownFixture];
  assert.strictEqual(engine.placeBet(state, 'uxwatch:' + JSON.stringify({ a: 'watch', fixtureId: 90 })).ok, false);

  state.fixtures = [{ id: 90, homeId: 2, awayId: 3, duelId: 1, played: false }];
  assert.strictEqual(engine.placeBet(state, 'uxwatch:' + JSON.stringify({ a: 'watch', fixtureId: 90 })).ok, false);
});

test('pauses progression for the queued match and restores fixture IDs', () => {
  const engine = makeEngine(), state = stateWithFixture();
  engine.placeBet(state, 'uxwatch:' + JSON.stringify({ a: 'watch', fixtureId: 90 }));
  const fixture = state.fixtures[0];
  assert.deepStrictEqual(engine.advance(state), { stopped: 'matchday', fixtureId: 90 });
  assert.strictEqual(fixture.homeId, 2);
  assert.strictEqual(state.userTeamId, 1);
  assert.strictEqual(engine.userSideId(state, fixture), 2);
  assert.deepStrictEqual(engine.sideLineup(state, fixture), [21, 22, 23]);
  assert.strictEqual(state.userTeamId, 1);
});

test('applies watched results as the selected club and clears the queue only after completion', () => {
  const engine = makeEngine(), state = stateWithFixture();
  engine.placeBet(state, 'uxwatch:' + JSON.stringify({ a: 'watch', fixtureId: 90 }));
  const fixture = state.fixtures[0];
  assert.deepStrictEqual(engine.applyUserResult(state, fixture), { seriesOver: true });
  assert.strictEqual(state.userTeamId, 1);
  assert.strictEqual(state.uxWatchFixtureId, undefined);
  assert.strictEqual(fixture.played, true);
});

test('clears a queued match when it is simulated instead', () => {
  const engine = makeEngine(), state = stateWithFixture();
  engine.placeBet(state, 'uxwatch:' + JSON.stringify({ a: 'watch', fixtureId: 90 }));
  engine.simulateFixture(state, state.fixtures[0]);
  assert.strictEqual(state.uxWatchFixtureId, undefined);
});

test('custom watch mode simulates only unqueued eligible matches when requested', () => {
  const engine = makeEngine(), state = stateWithFixture();
  state.currentDate = '2027-01-02';
  state.fixtures[0].ctId = 5;
  state.fixtures.push(
    { id: 91, ctId: 5, homeId: 2, awayId: 3, date: state.currentDate },
    { id: 92, ctId: 5, homeId: 1, awayId: 3, date: state.currentDate },
    { id: 93, ctId: 5, homeId: 2, awayId: 3, date: state.currentDate, ctFormat: '1v1' },
    { id: 94, ctId: 5, homeId: 2, awayId: 3, date: '2027-01-03' }
  );
  const send = (request) => engine.placeBet(state, 'uxwatch:' + JSON.stringify(request));
  assert.strictEqual(send({ a: 'simulate-custom' }).ok, false);
  assert.strictEqual(send({ a: 'custom-mode', enabled: true }).ok, true);
  assert.strictEqual(send({ a: 'watch', fixtureId: 93 }).ok, false);
  assert.strictEqual(send({ a: 'watch', fixtureId: 90 }).ok, true);
  assert.strictEqual(send({ a: 'simulate-custom' }).count, 1);
  assert.strictEqual(state.fixtures[1].played, true);
  for (const index of [0, 2, 3, 4]) assert(!state.fixtures[index].played);
  assert.strictEqual(send({ a: 'custom-mode', enabled: false }).ok, true);
  assert.strictEqual(engine.uxSpectator.pendingCustom(state).length, 0);
});
