'use strict';

const assert = require('assert');
const path = require('path');
const { test } = require('node:test');
const app = path.join(__dirname, '..', '..', 'app_extracted');
const events = require(path.join(app, 'engine', 'events.js'));
const real = require(path.join(app, 'data', 'rlcs-2027.json'));
const engine = require('../src/engine/btier-state').wrapEngine(require(path.join(app, 'engine', 'league.js')), { events, u64: true });
require('../src/engine/ux-spectate').install(engine);

let seed = 7;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const tournament = {
  id: 'watch-test', name: 'Watch Test', teams: 8,
  stages: [{ type: 'single', bestOf: 3, start: '2026-10-05', end: '2026-10-07', advance: 1 }]
};
const makeState = () => engine.generateLeague({
  teamName: real.regions[0].teams[0].name, real: { ...real, customTournaments: [tournament] },
  startDate: engine.careerStartFor(2027), calendar: 'rlcs', economy: 'real'
}, rand);
const send = (state, request) => engine.placeBet(state, 'uxwatch:' + JSON.stringify(request));

test('custom tournament fixtures wait for selection and progress after remaining matches are simulated', () => {
  const state = makeState();
  state.currentDate = '2026-10-05';
  assert.strictEqual(send(state, { a: 'custom-mode', enabled: true }).ok, true);
  engine.customTournaments.step(state, rand);
  const pending = engine.uxSpectator.pendingCustom(state);
  assert(pending.length >= 2, 'the round creates multiple selectable matches');
  const fixture = pending[0], date = state.currentDate;
  assert.strictEqual(engine.advance(state, rand, 'next').stopped, 'day');
  assert.strictEqual(state.currentDate, date);
  assert(pending.every((f) => !f.played), 'advancing does not simulate the matches');
  assert(send(state, { a: 'watch', fixtureId: fixture.id }).ok);
  assert.strictEqual(send(state, { a: 'simulate-custom' }).count, pending.length - 1);
  assert(!fixture.played && pending.slice(1).every((f) => f.played));
  engine.simulateFixture(state, fixture, rand);
  engine.customTournaments.step(state, rand);
  assert(state.customTournaments.events[0].stages[0].slots.some((slot) => slot.winner != null), 'results advance the bracket');
});

test('without watch mode custom matches still simulate normally', () => {
  const state = makeState();
  state.currentDate = '2026-10-05';
  engine.customTournaments.step(state, rand);
  assert(state.fixtures.some((f) => f.ctId != null && f.played), 'other clubs are simulated');
});

test('advancing to a custom tournament stops when its first round is created', () => {
  const state = makeState();
  state.currentDate = '2026-10-04';
  send(state, { a: 'custom-mode', enabled: true });
  engine.advance(state, rand, 'next');
  const pending = engine.uxSpectator.pendingCustom(state);
  assert(pending.length, 'newly created matches are available to watch');
  assert(pending.every((f) => !f.played), 'the new round is not simulated');
  assert.strictEqual(state.currentDate, '2026-10-05');
});

test('a completed match does not automatically simulate the rest of the custom round', () => {
  const state = makeState();
  state.currentDate = '2026-10-05';
  send(state, { a: 'custom-mode', enabled: true });
  engine.customTournaments.step(state, rand);
  const pending = engine.uxSpectator.pendingCustom(state);
  const first = pending[0], remaining = pending.slice(1);
  send(state, { a: 'watch', fixtureId: first.id });
  engine.simulateFixture(state, first, rand);
  engine.nextUserSeries(state, rand, first.id);
  assert(remaining.length && remaining.every((fixture) => !fixture.played));
  send(state, { a: 'custom-mode', enabled: false });
  engine.customTournaments.step(state, rand);
  assert(remaining.every((fixture) => fixture.played), 'turning off watch mode resumes simulation');
});
