'use strict';

const PREFIX = 'uxwatch:';
const NON_CLUB_FIXTURE_KEYS = ['duelId', 'nationId', 'natId', 'countryId'];

function install(engine, opts = {}) {
  const log = opts.log || (() => {});
  if (!engine) return null;
  if (engine.uxSpectator) return engine.uxSpectator;
  for (const name of ['placeBet', 'userSideId', 'sideLineup', 'userLineup', 'teamById', 'lineupFor', 'advance', 'applyUserResult']) {
    if (typeof engine[name] !== 'function') throw new Error('game ' + name + ' API is unavailable');
  }

  const original = {};
  for (const name of ['placeBet', 'userSideId', 'sideLineup', 'advance', 'nextUserSeries', 'applyUserResult', 'simulateFixture', 'simulateNextGame']) {
    if (typeof engine[name] === 'function') original[name] = engine[name];
  }

  function fixtureById(state, id) {
    return (state && Array.isArray(state.fixtures) ? state.fixtures : []).find((f) => String(f.id) === String(id)) || null;
  }

  function canWatch(state, fixture) {
    if (!state || !fixture || fixture.played || state.userTeamId == null ||
        fixture.homeId == null || fixture.awayId == null || fixture.homeId === fixture.awayId ||
        fixture.homeId === state.userTeamId || fixture.awayId === state.userTeamId ||
        (fixture.ctFormat && fixture.ctFormat !== '3v3') ||
        NON_CLUB_FIXTURE_KEYS.some((key) => fixture[key] != null) ||
        original.userSideId(state, fixture) != null) return false;
    const home = engine.teamById(state, fixture.homeId), away = engine.teamById(state, fixture.awayId);
    if (!home || !away) return false;
    return engine.lineupFor(state, home, fixture).length === 3 && engine.lineupFor(state, away, fixture).length === 3;
  }

  function selectedFixture(state) {
    if (!state || state.uxWatchFixtureId == null) return null;
    const fixture = fixtureById(state, state.uxWatchFixtureId);
    return canWatch(state, fixture) ? fixture : null;
  }

  function clearIfPlayed(state, fixture) {
    if (fixture && fixture.played && state && String(state.uxWatchFixtureId) === String(fixture.id)) {
      delete state.uxWatchFixtureId;
    }
  }

  function pendingCustom(state) {
    if (!state || !state.uxWatchCustom) return [];
    return (state.fixtures || []).filter((fixture) => fixture.ctId != null &&
      fixture.date <= state.currentDate && canWatch(state, fixture));
  }

  function action(state, request) {
    if (!state || !request || typeof request !== 'object' || Array.isArray(request)) {
      return { ok: false, error: 'Invalid watch-match request.' };
    }
    if (request.a === 'custom-mode') {
      if (typeof request.enabled !== 'boolean') return { ok: false, error: 'Invalid watch mode.' };
      state.uxWatchCustom = request.enabled;
      return { ok: true, enabled: state.uxWatchCustom };
    }
    if (request.a === 'simulate-custom') {
      if (!state.uxWatchCustom) return { ok: false, error: 'Turn on custom tournament watch mode first.' };
      const fixtures = pendingCustom(state).filter((fixture) => String(fixture.id) !== String(state.uxWatchFixtureId));
      for (const fixture of fixtures) engine.simulateFixture(state, fixture, Math.random);
      return { ok: true, count: fixtures.length };
    }
    if (request.a === 'clear') {
      delete state.uxWatchFixtureId;
      return { ok: true, fixtureId: null };
    }
    if (request.a !== 'watch') return { ok: false, error: 'Unknown watch-match action.' };
    const fixture = fixtureById(state, request.fixtureId);
    if (!canWatch(state, fixture)) {
      return { ok: false, error: 'Choose an unplayed 3v3 match between two other clubs.' };
    }
    state.uxWatchFixtureId = fixture.id;
    return { ok: true, fixtureId: fixture.id, date: fixture.date, homeId: fixture.homeId, awayId: fixture.awayId };
  }

  engine.placeBet = function watchMatchAction(state, kind) {
    if (typeof kind !== 'string' || !kind.startsWith(PREFIX)) return original.placeBet.apply(this, arguments);
    let request;
    try { request = JSON.parse(kind.slice(PREFIX.length)); }
    catch (e) { return { ok: false, error: 'Invalid watch-match request.' }; }
    try { return action(state, request); }
    catch (e) {
      log('watch match: action failed: ' + e.stack);
      return { ok: false, error: 'Could not schedule that match to watch.' };
    }
  };

  engine.userSideId = function userSideIdWithWatch(state, fixture) {
    if (selectedFixture(state) === fixture) return fixture.homeId;
    return original.userSideId.apply(this, arguments);
  };

  engine.sideLineup = function sideLineupForWatch(state, fixture) {
    if (selectedFixture(state) !== fixture) return original.sideLineup.apply(this, arguments);
    const previousTeam = state.userTeamId;
    state.userTeamId = fixture.homeId;
    try { return engine.userLineup(state); }
    finally { state.userTeamId = previousTeam; }
  };

  function withQueuedFixtureAsUser(state, callback, context, args) {
    const fixture = selectedFixture(state);
    if (!fixture) return callback.apply(context, args);
    const previousHome = fixture.homeId;
    fixture.homeId = state.userTeamId;
    try { return callback.apply(context, args); }
    finally { fixture.homeId = previousHome; }
  }

  engine.advance = function advanceToWatchMatch(state) {
    const result = withQueuedFixtureAsUser(state, original.advance, this, arguments);
    clearIfPlayed(state, fixtureById(state, state && state.uxWatchFixtureId));
    return result && result.stopped === 'watch-selection' ? { stopped: 'day' } : result;
  };
  if (original.nextUserSeries) {
    engine.nextUserSeries = function nextUserSeriesToWatchMatch(state) {
      const result = withQueuedFixtureAsUser(state, original.nextUserSeries, this, arguments);
      clearIfPlayed(state, fixtureById(state, state && state.uxWatchFixtureId));
      return result;
    };
  }

  engine.applyUserResult = function applyWatchedResult(state, fixture) {
    if (selectedFixture(state) !== fixture) return original.applyUserResult.apply(this, arguments);
    const previousTeam = state.userTeamId;
    state.userTeamId = fixture.homeId;
    try {
      const result = original.applyUserResult.apply(this, arguments);
      clearIfPlayed(state, fixture);
      return result;
    } finally { state.userTeamId = previousTeam; }
  };

  for (const name of ['simulateFixture', 'simulateNextGame']) {
    if (!original[name]) continue;
    engine[name] = function clearSimulatedWatch(state, fixture) {
      const result = original[name].apply(this, arguments);
      clearIfPlayed(state, fixture);
      return result;
    };
  }

  engine.uxSpectator = { canWatch, pendingCustom };
  log('watch match installed');
  return engine.uxSpectator;
}

module.exports = { install };
