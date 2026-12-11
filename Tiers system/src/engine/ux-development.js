'use strict';

const DAY = 86400000;
const RECOVERY = 25;
const AI_REST = 60;
const DAILY_GAIN = 0.025;
const RATES = { ranked: 0.0006, scrim: 0.004, tournament: 0.006 };
const LOAD = { ranked: 0.35, scrim: 2, tournament: 3 };
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const dateNumber = (date) => Date.parse(date + 'T12:00:00Z');
const adjusted = new WeakSet();

function fatigue(player, date) {
  const data = player && player.uxFitness;
  if (!data) return 0;
  const elapsed = Math.floor((dateNumber(date) - dateNumber(data.date)) / DAY);
  return Math.max(0, data.fatigue - Math.max(0, elapsed - 1) * RECOVERY);
}

function work(player, date, kind, games = 1) {
  if (!player || player.retired || !Number.isFinite(player.rating) || !RATES[kind] || !Number.isInteger(games) || games <= 0) return;
  let data = player.uxFitness;
  if (!data || data.date !== date) {
    data = player.uxFitness = { date, fatigue: fatigue(player, date), games: 0, gain: 0 };
  }
  const current = Number.isFinite(player.ratingExact) ? player.ratingExact : player.rating;
  const potential = Number.isFinite(player.potential) ? player.potential : 99;
  const fade = Math.pow(0.5, Math.max(0, current - potential) / 3);
  const age = Number.isFinite(player.age) && player.age >= 26 ? 0.5 : 1;
  const rate = RATES[kind] * fade * age;
  let gain = 0;
  for (let i = 0; i < games; i++) gain += rate / (1 + (data.games + i) / 40);
  gain = Math.min(gain, Math.max(0, DAILY_GAIN - data.gain), Math.max(0, 99 - current));
  data.games += games;
  data.gain += gain;
  data.fatigue = clamp(data.fatigue + LOAD[kind] * games, 0, 100);
  player.ratingExact = current + gain;
  player.rating = Math.floor(player.ratingExact + 1e-9);
}

function installBase(engine, simulationModel) {
  const advance = engine.advance;
  if (typeof advance !== 'function') return;
  const modelPath = Object.keys(require.cache).find((key) => /engine[\\/]sim-model\.js$/.test(key));
  const model = simulationModel || (modelPath && require.cache[modelPath].exports);
  const botRating = engine.botRating;
  engine.advance = function advanceWithDevelopment(state) {
    if (!state || !Array.isArray(state.players)) return advance.apply(this, arguments);
    const previous = new Map(state.players.map((p) => [p.id, p.career && p.career.games || 0]));
    let undo;
    if (model && typeof model.carFor === 'function' && typeof botRating === 'function' && typeof engine.difficultyOf === 'function') {
      const carFor = model.carFor;
      model.carFor = function carWithFatigue(player, rating) {
        const penalty = Math.floor(fatigue(player, state.currentDate) / 20);
        if (!penalty || !Number.isFinite(rating)) return carFor.apply(this, arguments);
        const difficulty = engine.difficultyOf(state);
        let low = -100, high = 200;
        for (let i = 0; i < 16; i++) {
          const middle = (low + high) / 2;
          if (botRating(middle, difficulty) < rating) low = middle;
          else high = middle;
        }
        const args = Array.from(arguments);
        args[1] = botRating((low + high) / 2 - penalty, difficulty);
        return carFor.apply(this, args);
      };
      undo = () => { model.carFor = carFor; };
    } else {
      undo = applyFatigue(state);
    }
    let result;
    try { result = advance.apply(this, arguments); } finally { undo(); }
    for (const p of state.players) {
      const count = (p.career && p.career.games || 0) - (previous.get(p.id) || 0);
      if (count > 0) work(p, state.currentDate, 'tournament', count);
    }
    return result;
  };
}

function applyFatigue(state) {
  const applied = [];
  for (const p of state.players || []) {
    const penalty = Math.floor(fatigue(p, state.currentDate) / 20);
    if (!penalty || !Number.isFinite(p.rating)) continue;
    p.rating -= penalty;
    if (Number.isFinite(p.ratingExact)) p.ratingExact -= penalty;
    adjusted.add(p);
    applied.push([p, penalty, p.rating]);
  }
  return () => {
    for (const [p, penalty, appliedRating] of applied) {
      if (Number.isFinite(p.ratingExact)) p.ratingExact += penalty;
      if (p.rating === appliedRating || !Number.isFinite(p.ratingExact)) p.rating += penalty;
      else p.rating = Math.floor(p.ratingExact + 1e-9);
      adjusted.delete(p);
    }
  };
}

function installMatches(engine) {
  const playerStates = new WeakMap();
  const playerById = engine.playerById, matchRating = engine.matchRating;
  if (typeof playerById === 'function' && typeof matchRating === 'function') {
    engine.playerById = function playerWithFitnessDate(state) {
      const player = playerById.apply(this, arguments);
      if (player && state) playerStates.set(player, state);
      return player;
    };
    engine.matchRating = function matchRatingWithFatigue(player) {
      const rating = matchRating.apply(this, arguments), state = player && playerStates.get(player);
      return state && !adjusted.has(player) ? rating - Math.floor(fatigue(player, state.currentDate) / 20) : rating;
    };
  }
  const active = new WeakSet();
  for (const name of ['simulateFixture', 'simulateNextGame', 'applyUserResult']) {
    const fn = engine[name];
    if (typeof fn !== 'function') continue;
    engine[name] = function matchWithDevelopment(state, fixture) {
      if (!state || !fixture || fixture.ranked || !Array.isArray(state.players) || active.has(state)) return fn.apply(this, arguments);
      const before = (fixture.games || []).length;
      const undo = name === 'applyUserResult' ? null : applyFatigue(state);
      active.add(state);
      let result;
      try { result = fn.apply(this, arguments); }
      finally { active.delete(state); if (undo) undo(); }
      const kind = fixture.scrimId != null ? 'scrim' : 'tournament';
      const players = new Map(state.players.map((p) => [p.id, p]));
      for (const game of (fixture.games || []).slice(before)) {
        const ids = new Set((game.homeLines || []).concat(game.awayLines || []).map((line) => line.id));
        for (const id of ids) work(players.get(id), state.currentDate, kind);
      }
      return result;
    };
  }
  engine.runTraining = function noStandardTraining() {
    return { ok: false, error: 'Standard training has been replaced by ranked matches, scrims and tournament matches.' };
  };
}

module.exports = { fatigue, work, installBase, installMatches, AI_REST, LOAD };
