'use strict';
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const D = require('../src/engine/ux-development');
const ranked = require('../src/engine/ux-ranked');
const day = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

{
  let playerMode = true;
  const context = {
    __academy: { SECTIONS: [], status: () => 'open' }, trainingTileHtml: () => 'player drills',
    tileHtml: (options) => options.action, showModal() {}, render() {}, tl: (text) => text,
    isPlayerMode: () => playerMode, C: () => ({ season: 1 }),
    document: { createElement: () => ({}), head: { appendChild() {} }, addEventListener() {} }
  };
  context.window = context;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'academy-ui.js'), 'utf8'), context);
  assert(context.trainingTileHtml().includes('player drills'), 'player drills remain accessible');
  assert(context.trainingTileHtml().includes('ux-scrims-open'), 'player career can open scrims');
  playerMode = false;
  assert(context.trainingTileHtml().includes('academy-open'), 'academy remains accessible');
  assert(context.trainingTileHtml().includes('ux-scrims-open'), 'manager career can open scrims');
}

{
  const few = { id: 1, rating: 70, potential: 80 }, many = { id: 2, rating: 70, potential: 80 };
  D.work(few, '2030-01-01', 'ranked', 1);
  D.work(many, '2030-01-01', 'ranked', 100);
  assert(many.ratingExact > few.ratingExact && many.uxFitness.fatigue > few.uxFitness.fatigue);
  assert(many.ratingExact - 70 <= 0.025 + 1e-9, 'daily development has diminishing returns');
  assert.strictEqual(D.fatigue(many, '2030-01-02'), many.uxFitness.fatigue, 'no rest day has passed');
  assert.strictEqual(D.fatigue(many, '2030-01-03'), Math.max(0, many.uxFitness.fatigue - 25), 'one full rest day recovers fatigue');
  const saved = JSON.parse(JSON.stringify(many));
  D.work(saved, '2030-01-03', 'tournament');
  assert(saved.uxFitness.fatigue < many.uxFitness.fatigue && saved.ratingExact > many.ratingExact, 'recovery and development survive save/load');
  const atMax = { rating: 99, ratingExact: 99, potential: 99 };
  D.work(atMax, '2030-01-01', 'tournament');
  assert.strictEqual(atMax.rating, 99);
}

{
  const player = { id: 1, rating: 80, ratingExact: 80, potential: 90, career: { games: 0 },
    uxFitness: { date: '2030-01-01', fatigue: 80, games: 0, gain: 0 } };
  const state = { currentDate: '2030-01-01', players: [player] };
  const model = { carFor(p, rating) { return rating; } }, original = model.carFor;
  const engine = { botRating(rating) { return rating; }, difficultyOf() { return {}; },
    advance(s) {
      assert.strictEqual(s.players[0].rating, 80, 'daily processing sees the permanent rating');
      assert(Math.abs(model.carFor(player, 80) - 76) < 0.01, 'fatigue affects simulation strength');
      s.players[0].career.games++; return { stopped: 'day' };
    } };
  D.installBase(engine, model);
  engine.advance(state);
  assert.strictEqual(model.carFor, original, 'simulation hook is restored after advance');
  assert(player.ratingExact > 80 && player.ratingExact < 80.01, 'temporary penalty is restored and the game develops the player');
  assert.strictEqual(player.uxFitness.fatigue, 83);
}

{
  const player = { id: 1, rating: 80, uxFitness: { date: '2030-01-01', fatigue: 80 } };
  const state = { currentDate: '2030-01-02', players: [player] };
  const model = { carFor(p, rating) { return rating; } }, original = model.carFor;
  const engine = { botRating(rating) { return rating; }, difficultyOf() { return {}; },
    advance(s) {
      s.currentDate = '2030-01-03';
      assert(Math.abs(model.carFor(player, 80) - 78) < 0.01, 'simulation uses the match date for recovery');
      throw new Error('test failure');
    } };
  D.installBase(engine, model);
  assert.throws(() => engine.advance(state), /test failure/);
  assert.strictEqual(model.carFor, original, 'simulation hook is restored after errors');
}

{
  const players = [1, 2, 3].map((id) => ({ id, rating: 80, potential: 90 }));
  const state = { currentDate: '2030-01-01', players };
  const fx = { games: [], played: false };
  const engine = {
    simulateFixture(s, fixture) {
      if (fixture.played) return;
      fixture.games.push({ homeLines: [{ id: 1 }], awayLines: [{ id: 2 }] });
      fixture.played = true;
    },
    simulateNextGame(s, fixture) { this.simulateFixture(s, fixture); }
  };
  D.installMatches(engine);
  engine.simulateNextGame(state, fx);
  assert.strictEqual(players[0].uxFitness.games, 1, 'nested simulation is counted once');
  assert.strictEqual(players[1].uxFitness.games, 1);
  assert(!players[2].uxFitness, 'a bench player receives no development or fatigue');
  engine.simulateFixture(state, fx);
  assert.strictEqual(players[0].uxFitness.games, 1, 'an already played game is not counted again');
  assert(!engine.runTraining(state).ok, 'standard training is unavailable');
}

{
  const player = { id: 1, rating: 80, ratingExact: 80, uxFitness: { date: '2030-01-01', fatigue: 80 } };
  const state = { currentDate: '2030-01-01', players: [player] };
  const engine = {
    playerById(s, id) { return s.players.find((p) => p.id === id); },
    matchRating(p) { return p.rating; },
    simulateFixture(s) { assert.strictEqual(this.matchRating(this.playerById(s, 1)), 76, 'simulation does not apply fatigue twice'); }
  };
  D.installMatches(engine);
  assert.strictEqual(engine.matchRating(engine.playerById(state, 1)), 76, 'played-match bot strength reflects fatigue');
  engine.simulateFixture(state, { games: [] });
  assert.strictEqual(player.rating, 80, 'temporary penalty is restored');
  state.currentDate = '2030-01-03';
  assert.strictEqual(engine.matchRating(player), 78, 'played-match bot strength reflects recovery');
}

{
  const players = [1, 2].map((id) => ({ id, rating: 80, potential: 90 }));
  const state = { currentDate: '2030-01-01', players }, fixture = { games: [] };
  const engine = { applyUserResult(s, fx) { fx.games.push({ homeLines: [{ id: 1 }], awayLines: [{ id: 2 }] }); } };
  D.installMatches(engine);
  engine.applyUserResult(state, fixture, {});
  assert(players.every((p) => p.uxFitness.games === 1), 'played-match results develop all participants');
}

{
  const players = Array.from({ length: 9 }, (_, i) => ({ id: i + 1, name: 'P' + i, teamId: i ? 2 : 1, rating: 80, potential: 90 }));
  const state = { startDate: '2030-01-01', currentDate: '2030-01-01', userTeamId: 1, userPlayerId: 1,
    teams: [{ id: 1, region: 'eu', playerIds: [1] }, { id: 2, region: 'eu', playerIds: [] }], players };
  const result = ranked.queue(state, '2v2', 1, () => 0.5);
  assert(result.ok);
  for (const entry of result.rankedMatch.sides.flat()) assert.strictEqual(players.find((p) => p.id === entry.id).uxFitness.games, 1);
  for (const p of players.slice(1)) p.uxFitness = { date: state.currentDate, fatigue: 80, games: 0, gain: 0 };
  assert.deepStrictEqual(ranked.worldDaily(state), [], 'tired AI players take a ranked rest day');
  state.currentDate = day(state.currentDate, 2);
  const stats = ranked.worldDaily(state);
  assert(stats.length && stats.some((row) => row.players.some((entry) => entry.played > 0)), 'rested AI players return to ranked');
}

{
  const APP = path.join(__dirname, '..', '..', 'app_extracted');
  const engine = require('../src/engine/btier-state').wrapEngine(require(path.join(APP, 'engine', 'league.js')), {
    events: require(path.join(APP, 'engine', 'events.js')), u64: true, social: false
  });
  const real = require(path.join(APP, 'data', 'rlcs-2027.json'));
  let seed = 5;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  let state = engine.generateLeague({ teamName: 'Team Vitality', real, startDate: engine.careerStartFor(2027), calendar: 'rlcs',
    economy: 'real', mode: 'player', playerName: 'Probe', playerRating: 70 }, rand);
  assert(!state.tierB && !state.u64, 'normal player career');
  let booked;
  for (const club of state.teams.filter((t) => t.id !== state.userTeamId && t.region === engine.teamById(state, state.userTeamId).region)) {
    booked = engine.placeBet(state, 'uxs:' + JSON.stringify({ a: 'book', oppId: club.id, fmt: '1v1', bo: 3, weeks: 1 }), 0, 0, 0);
    if (booked.ok || !booked.declined) break;
  }
  assert(booked.ok, JSON.stringify(booked));
  state = JSON.parse(JSON.stringify(state));
  let fixture;
  for (let i = 0; i < 40 && !fixture; i++) {
    const result = engine.advance(state, rand, 'day');
    if (result.stopped !== 'matchday') continue;
    const next = engine.fixtureById(state, result.fixtureId);
    if (next.scrimId != null) fixture = next;
    else { engine.simulateFixture(state, next, rand); engine.nextUserSeries(state, rand, next.id); }
  }
  assert(fixture && engine.sideLineup(state, fixture).includes(state.userPlayerId));
  engine.simulateNextGame(state, fixture, rand);
  let player = engine.playerById(state, state.userPlayerId);
  assert.strictEqual(player.uxFitness.games, 1, 'the player develops from the first scrim game');
  state = JSON.parse(JSON.stringify(state));
  fixture = engine.fixtureById(state, fixture.id);
  while (!fixture.played) engine.simulateNextGame(state, fixture, rand);
  player = engine.playerById(state, state.userPlayerId);
  assert.strictEqual(player.uxFitness.games, fixture.games.length, 'resuming a series does not recount previous games');
}
console.log('match development ok');
