'use strict';
const assert = require('assert');
const path = require('path');
const APP = path.join(__dirname, '..', '..', 'app_extracted');
const events = require(path.join(APP, 'engine', 'events.js'));
const real = require(path.join(APP, 'data', 'rlcs-2027.json'));
const R = require('../src/engine/ux-ranked');
const engine = require('../src/engine/btier-state').wrapEngine(require(path.join(APP, 'engine', 'league.js')), { events });
const rand = (seed) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const career = (mode) => engine.generateLeague({ teamName: 'Team Vitality', real: JSON.parse(JSON.stringify(real)), startDate: engine.careerStartFor(2027), calendar: 'rlcs', economy: 'real', mode, playerName: 'Probe', playerRating: 80 }, rand(3));
const call = (state, data) => engine.placeBet(state, 'uxrank:' + JSON.stringify(data), 0, 0, 0);

{
  const cutoffs = {
    '1v1': [-100, 146, 200, 260, 320, 380, 440, 500, 560, 620, 680, 740, 800, 875, 920, 995, 1054, 1100, 1175, 1224, 1284, 1342],
    '2v2': [-100, 169, 229, 292, 353, 413, 472, 533, 586, 641, 706, 766, 833, 915, 994, 1075, 1195, 1315, 1435, 1575, 1715, 1860],
    '3v3': [-100, 167, 231, 280, 340, 400, 460, 520, 580, 640, 705, 760, 835, 915, 980, 1075, 1195, 1315, 1435, 1575, 1715, 1864]
  };
  const names = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Champion', 'Grand Champion'];
  const roman = ['I', 'II', 'III', 'IV'];
  for (const [format, limits] of Object.entries(cutoffs)) {
    for (let i = 0; i < limits.length - 1; i++) {
      const tier = names[Math.floor(i / 3)] + ' ' + roman[i % 3] + ' Division ';
      for (let division = 0; division < 4; division++) {
        const first = limits[i] + Math.ceil((limits[i + 1] - limits[i]) * division / 4);
        assert.strictEqual(R.rank(first, format), tier + roman[division], format + ' division starts at ' + first);
        if (division) assert.strictEqual(R.rank(first - 1, format), tier + roman[division - 1]);
      }
      assert.strictEqual(R.rank(limits[i + 1] - 1, format), tier + 'IV');
    }
    assert.strictEqual(R.rank(limits[limits.length - 1], format), 'Supersonic Legend');
  }
}
for (const mode of ['manager', 'player']) {
  const state = career(mode);
  const club = state.teams.find((t) => t.id === state.userTeamId);
  const id = mode === 'player' ? state.userPlayerId : club.playerIds[0];
  const season = JSON.stringify(state.players.map((p) => p.season));
  for (const format of R.FORMATS) {
    const start = format === '1v1' ? R.DUEL_START : R.START;
    const r = call(state, { a: 'queue', format, playerId: id });
    assert(r.ok, JSON.stringify(r));
    const m = r.rankedMatch, all = m.sides.flat(), size = Number(format[0]);
    assert.strictEqual(m.sides[0].length, size);
    assert.strictEqual(m.sides[1].length, size);
    assert.strictEqual(new Set(all.map((p) => p.id)).size, size * 2);
    assert.strictEqual(m.sides[0][0].id, id);
    for (const p of all) {
      assert.strictEqual(p.before, start);
      assert.strictEqual(R.rating(state, p.id, format), p.after);
      assert.notStrictEqual(p.before, p.after);
    }
  }
  assert.strictEqual(JSON.stringify(state.players.map((p) => p.season)), season);
  const saved = JSON.parse(JSON.stringify(state));
  assert.deepStrictEqual(saved.uxRanked, state.uxRanked);
  assert(call(saved, { a: 'queue', format: '2v2', playerId: id }).ok, 'loaded career can queue');
  const before = JSON.stringify(state.uxRanked);
  assert(!call(state, { a: 'queue', format: '4v4', playerId: id }).ok);
  const outsider = state.players.find((p) => !p.retired && !(club.playerIds || []).includes(p.id) && p.id !== state.userPlayerId);
  assert(!call(state, { a: 'queue', format: '1v1', playerId: outsider.id }).ok);
  assert(!call(state, { a: 'queue', format: '1v1', playerId: null }).ok);
  assert.strictEqual(JSON.stringify(state.uxRanked), before, 'invalid requests do not change ratings');
  if (mode === 'player') {
    const handler = engine.openToPlayer((event, arg) => {
      if (engine.isPlayerCareer(state)) return { ok: false, error: 'Player careers are blocked.' };
      return engine.placeBet(state, arg.kind, 0, 0, 0);
    });
    assert(handler(null, { kind: 'uxrank:' + JSON.stringify({ a: 'queue', format: '1v1', playerId: id }) }).ok, 'player IPC passes through the career gate');
  }
}
{
  const state = career('manager'), id = state.teams.find((t) => t.id === state.userTeamId).playerIds[0];
  let r = R.queue(state, '1v1', id, () => 0);
  assert(r.ok && r.rankedMatch.won);
  assert.strictEqual(R.rating(state, id, '1v1'), R.DUEL_START + 3);
  assert.strictEqual(R.rating(state, id, '2v2'), R.START);
  r = R.queue(state, '1v1', id, () => 0.999);
  assert(r.ok && !r.rankedMatch.won && R.rating(state, id, '1v1') < R.DUEL_START + 3);
  state.players = state.players.filter((p) => p.id === id);
  const snapshot = JSON.stringify(state.uxRanked);
  assert(!R.queue(state, '3v3', id).ok);
  assert.strictEqual(JSON.stringify(state.uxRanked), snapshot);
  assert(!engine.placeBet(state, 'uxrank:{').ok);
}
{
  const duel = (mine, theirs, win) => {
    const state = { startDate: '2030-01-01', currentDate: '2030-01-01', userTeamId: 1, userPlayerId: 1,
      teams: [{ id: 1, region: 'eu', playerIds: [1] }, { id: 2, region: 'eu' }],
      players: [{ id: 1, name: 'User', teamId: 1, rating: 80 }, { id: 2, name: 'Opponent', teamId: 2, rating: 80 }],
      uxRanked: { version: 3, players: { 1: { '1v1': mine }, 2: { '1v1': theirs } }, history: [] } };
    const result = R.queue(state, '1v1', 1, () => win ? 0 : 0.999);
    assert(result.ok && result.rankedMatch.won === win);
    return result.rankedMatch.sides.map((side) => side[0].after - side[0].before);
  };
  assert.deepStrictEqual(duel(1200, 1200, true), [3, -3], 'equal ratings use the standard Elo expectation');
  assert.deepStrictEqual(duel(1200, 1200, false), [-3, 3], 'rounding is symmetric');
  assert.deepStrictEqual(duel(1000, 1200, true), [5, -5], 'an upset earns more Elo');
  assert.deepStrictEqual(duel(1000, 1200, false), [-1, 1], 'losing to a favorite costs less');
  assert.deepStrictEqual(duel(1200, 1000, true), [1, -1], 'a favorite earns less for winning');
  assert.deepStrictEqual(duel(1200, 1000, false), [-5, 5], 'losing to an underdog costs more');
  assert.deepStrictEqual(duel(1900, 1900, true), [3, -3], 'the target peak is not an MMR cap');
  assert.strictEqual(duel(0, 1000, false)[0], 0, 'MMR remains nonnegative');
}
{
  let state = { startDate: '2030-01-01', currentDate: '2030-01-01', userTeamId: 1, userPlayerId: 1,
    teams: [{ id: 1, region: 'eu', playerIds: [1] }, { id: 2, region: 'eu' }],
    players: [{ id: 1, name: 'User', teamId: 1, rating: 80 }, { id: 2, name: 'Opponent', teamId: 2, rating: 80 }] };
  for (let i = 0; i < 20; i++) {
    assert(R.queue(state, '1v1', 1, () => i % 2 ? 0.999 : 0).ok);
    if (i === 9) state = JSON.parse(JSON.stringify(state));
  }
  const total = state.uxRanked.players[1]['1v1'] + state.uxRanked.players[2]['1v1'];
  assert(Math.abs(total - 2400.8) < 1e-8, 'both players receive the fractional match bonus without losing precision after reload');
  assert(Number.isInteger(R.rating(state, 1, '1v1')), 'displayed MMR remains whole');
  state.uxRanked.players[1]['1v1'] = 1000;
  state.uxRanked.players[2]['1v1'] = 2500;
  assert(R.queue(state, '1v1', 1, () => 0.999).ok);
  assert(state.uxRanked.players[1]['1v1'] <= 1000, 'a match bonus cannot turn a loss into a rating increase');
}
{
  const state = { startDate: '2030-01-01', currentDate: '2030-01-01', userTeamId: 1, userPlayerId: 1, nextId: 5,
    teams: [{ id: 1, region: 'eu', playerIds: [1] }, { id: 2, region: 'eu' }],
    players: Array.from({ length: 4 }, (_, i) => ({ id: i + 1, name: 'P' + i, teamId: i ? 2 : 1, rating: 80 })),
    uxRanked: { version: 3, players: Object.fromEntries([1000, 1300, 1500, 1700].map((mmr, i) => [i + 1, { '2v2': mmr }])), history: [] } };
  assert(R.prepare(state, '2v2', 1, () => 0).ok);
  assert(engine.applyUserResult(state, state.uxRanked.fixture, { teamGoals: 2, oppGoals: 1 }).seriesOver);
  const match = state.uxRanked.history[0];
  assert.deepStrictEqual(match.sides.map((side) => side.map((p) => p.after - p.before)), [[9, 9], [-9, -9]], 'manual team Elo uses both teams average ratings');
}
for (const format of ['2v2', '3v3']) {
  const size = Number(format[0]);
  const players = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: 'P' + (i + 1), teamId: i ? 2 : 1, rating: 80 }));
  players[2].teamId = -1; players[2].home = 'eu';
  players[3].teamId = 3;
  players[8].teamId = 4;
  players[9].retired = true;
  const ratings = Object.fromEntries(players.map((p, i) => [p.id, { [format]: i === 8 || i === 9 ? 1000 : 1000 + i }]));
  const state = { startDate: '2030-01-01', currentDate: '2030-01-01', userTeamId: 1, userPlayerId: 1, nextId: 100,
    teams: [{ id: 1, region: 'eu', playerIds: [1] }, { id: 2, region: 'eu' }, { id: 3, region: 'eu_b' }, { id: 4, region: 'na' }],
    players, uxRanked: { version: 3, players: ratings, history: [] } };
  const prepared = R.prepare(state, format, 1, () => 0);
  assert(prepared.ok, JSON.stringify(prepared));
  const sides = state.uxRanked.pending.sides, selected = sides.flat();
  assert.deepStrictEqual(selected.slice().sort((a, b) => a - b), Array.from({ length: size * 2 }, (_, i) => i + 1), 'closest same-region players are selected, including free agents and Tier B');
  assert.strictEqual(sides[0][0], 1, 'the selected player stays on the user team');
  const sum = (side) => side.reduce((n, id) => n + ratings[id][format], 0);
  const gap = Math.abs(sum(sides[0]) - sum(sides[1]));
  const alternatives = [];
  for (let mask = 0; mask < (1 << (selected.length - 1)); mask++) {
    const home = [1], away = [];
    for (let i = 1; i < selected.length; i++) (mask & (1 << (i - 1)) ? home : away).push(selected[i]);
    if (home.length === size) alternatives.push(Math.abs(sum(home) - sum(away)));
  }
  assert.strictEqual(gap, Math.min(...alternatives), 'teams have the closest possible average MMR');
  state.uxRanked.pending = null;
  state.players = state.players.filter((p) => p.id === 1 || p.teamId === 4);
  assert(/Not enough active players in this region/.test(R.queue(state, format, 1, () => 0).error), 'another region cannot fill a short queue');
}
for (const mode of ['manager', 'player']) for (const format of R.FORMATS) {
  let state = career(mode);
  const start = format === '1v1' ? R.DUEL_START : R.START;
  const club = state.teams.find((t) => t.id === state.userTeamId);
  const id = mode === 'player' ? state.userPlayerId : club.playerIds.find((p) => p !== state.userPlayerId);
  const season = JSON.stringify(state.players.map((p) => p.season));
  const prepared = call(state, { a: 'prepare', format, playerId: id });
  assert(prepared.ok, JSON.stringify(prepared));
  state = JSON.parse(JSON.stringify(state));
  const fx = engine.fixtureById(state, prepared.fixtureId), pending = state.uxRanked.pending;
  assert(fx && !fx.played && !state.fixtures.some((f) => f.id === fx.id));
  assert.strictEqual(engine.userSideId(state, fx), state.userTeamId);
  assert.deepStrictEqual(engine.sideLineup(state, fx), [state.userPlayerId].concat(pending.sides[0].slice(1)));
  assert.deepStrictEqual(engine.lineupFor(state, engine.teamById(state, fx.awayId), fx), pending.sides[1]);
  assert.strictEqual(R.rating(state, id, format), start, 'no rating change before playing');
  assert(!call(state, { a: 'queue', format, playerId: id }).ok, 'one queued match at a time');
  state.pendingMatch = fx.id;
  assert(!call(state, { a: 'cancel' }).ok, 'cannot cancel a running match from the queue');
  state.pendingMatch = null;
  assert(engine.applyUserResult(state, fx, { teamGoals: 1, oppGoals: 1 }, rand(9)).error, 'incomplete results do not count');
  assert.strictEqual(R.rating(state, id, format), start);
  const result = engine.applyUserResult(state, fx, { teamGoals: 3, oppGoals: 1 }, rand(9));
  assert(result.seriesOver && fx.played && R.rating(state, id, format) > start);
  assert.strictEqual(state.uxRanked.history.length, 1);
  assert.strictEqual(engine.nextUserSeries(state, rand(1), fx.id), null);
  assert(engine.applyUserResult(state, fx, { teamGoals: 3, oppGoals: 1 }, rand(9)).error, 'result cannot count twice');
  assert.strictEqual(JSON.stringify(state.players.map((p) => p.season)), season, 'ranked games do not change season stats');
  assert(call(state, { a: 'prepare', format, playerId: id }).ok);
  const before = JSON.stringify(state.uxRanked.players);
  assert(call(state, { a: 'cancel' }).ok);
  assert.strictEqual(JSON.stringify(state.uxRanked.players), before, 'cancellation does not change ratings');
}
{
  const state = career('player'), id = state.userPlayerId;
  assert(call(state, { a: 'prepare', format: '1v1', playerId: id }).ok);
  const fx = state.uxRanked.fixture;
  assert(engine.applyUserResult(state, fx, { teamGoals: 0, oppGoals: 2 }).seriesOver);
  assert(R.rating(state, id, '1v1') < R.DUEL_START, 'a real loss reduces MMR');
}
{
  const state = career('manager'), id = state.teams.find((t) => t.id === state.userTeamId).playerIds[0];
  state.uxRanked = { players: { [id]: { '1v1': 800, '2v2': 2000 } }, history: [] };
  assert.strictEqual(R.rating(state, id, '1v1'), 1200, 'old ratings reset before the first action');
  assert.strictEqual(R.rating(state, id, '2v2'), 1660);
  assert(call(state, { a: 'queue', format: '1v1', playerId: id }).ok);
  const changed = R.rating(state, id, '1v1');
  assert.notStrictEqual(changed, 1200);
  assert.strictEqual(R.rating(state, id, '2v2'), 1660);
  const saved = JSON.parse(JSON.stringify(state));
  assert.strictEqual(R.rating(saved, id, '1v1'), changed, 'migration runs only once');
  assert(call(saved, { a: 'queue', format: '2v2', playerId: id }).ok);
  assert.strictEqual(R.rating(saved, id, '1v1'), changed);
}
{
  let state = career('player'), id = state.userPlayerId;
  assert(call(state, { a: 'prepare', format: '1v1', playerId: id }).ok);
  const pending = JSON.stringify(state.uxRanked.pending);
  const other = state.players.find((p) => p.id !== id && !state.uxRanked.pending.sides.flat().includes(p.id));
  state.uxRanked.version = 2;
  state.uxRanked.players = { [id]: { '1v1': 1800, '2v2': 1725, '3v3': 1550 }, [other.id]: { '1v1': 1400, '2v2': 1900 } };
  state.uxRanked.auto[id] = { games: 5, formats: ['2v2'], cursor: 9, lastDay: state.currentDate };
  const config = JSON.stringify(state.uxRanked.auto);
  assert.strictEqual(R.rating(state, id, '1v1'), 1200, 'old 1v1 ratings appear reset before migration');
  assert.strictEqual(R.rating(state, id, '2v2'), 1725, 'other ratings remain visible before migration');
  assert(engine.applyUserResult(state, state.uxRanked.fixture, { teamGoals: 2, oppGoals: 0 }).seriesOver);
  assert.strictEqual(state.uxRanked.history[0].sides[0][0].before, 1200);
  assert.strictEqual(R.rating(state, other.id, '1v1'), 1200, 'every player is reset');
  assert.strictEqual(R.rating(state, id, '2v2'), 1725);
  assert.strictEqual(R.rating(state, id, '3v3'), 1550);
  assert.strictEqual(R.rating(state, other.id, '2v2'), 1900);
  assert.strictEqual(JSON.stringify(state.uxRanked.auto), config);
  assert(pending && !state.uxRanked.pending, 'the pending match remains playable through migration');
  const changed = R.rating(state, id, '1v1');
  state = JSON.parse(JSON.stringify(state));
  assert.strictEqual(R.rating(state, id, '1v1'), changed, 'migration does not repeat after saving');
  assert(call(state, { a: 'queue', format: '2v2', playerId: id }).ok);
  assert.strictEqual(R.rating(state, id, '1v1'), changed, 'other actions do not reset 1v1 again');
}
{
  const state = { players: Array.from({ length: 105 }, (_, i) => ({ id: i + 1, name: 'Player ' + String(i + 1).padStart(3, '0') })) };
  state.uxRanked = { version: 3, players: { 105: { '1v1': 1900 }, 104: { '1v1': 1800 } }, history: [] };
  const top = R.leaderboard(state, '1v1');
  assert.strictEqual(top.length, 100);
  assert.deepStrictEqual(top.slice(0, 2).map((p) => p.id), [105, 104]);
  assert.strictEqual(top[2].mmr, 1200);
  assert.strictEqual(R.leaderboard(state, '2v2')[0].id, 1, 'playlists and ties are independent');
  state.players[0].retired = true;
  assert(!R.leaderboard(state, '2v2').some((p) => p.id === 1), 'retired players are not ranked');
}
for (const mode of ['manager', 'player']) {
  let state = career(mode);
  const club = state.teams.find((t) => t.id === state.userTeamId);
  const id = mode === 'player' ? state.userPlayerId : club.playerIds[0];
  const config = (games, formats) => call(state, { a: 'auto', playerId: id, games, formats });
  assert(!config(101, ['1v1']).ok && !config(1, []).ok && !config(2, ['1v1', '1v1']).ok);
  assert(config(100, ['1v1', '2v2', '3v3']).ok);
  const before = state.currentDate;
  let result = engine.advance(state, rand(33), 'day');
  assert.notStrictEqual(state.currentDate, before, JSON.stringify(result));
  assert.strictEqual(state.uxRanked.auto[id].lastPlayed, 100, 'all configured games are played');
  assert.strictEqual(state.uxRanked.auto[id].cursor, 100);
  assert.strictEqual(state.uxRanked.auto[id].error, '');
  const current = JSON.stringify(state.uxRanked);
  R.daily(state);
  assert.strictEqual(JSON.stringify(state.uxRanked), current, 'a simulated day cannot run twice');
  state = JSON.parse(JSON.stringify(state));
  const dateBeforeSkip = state.currentDate;
  result = engine.advance(state, rand(34), 'next');
  const skipped = (Date.parse(state.currentDate + 'T12:00:00Z') - Date.parse(dateBeforeSkip + 'T12:00:00Z')) / 86400000;
  assert(skipped > 0, 'long sim advanced');
  assert.strictEqual(state.uxRanked.auto[id].cursor, 100 + skipped * 100, 'each simulated day runs the configured number of games');
  assert(config(0, []).ok);
  const cursor = state.uxRanked.auto[id].cursor;
  engine.advance(state, rand(35), 'day');
  assert.strictEqual(state.uxRanked.auto[id].cursor, cursor, 'disabled auto-queue stays off');
}
{
  let state = { startDate: '2030-01-01', currentDate: '2030-01-01', userTeamId: 1, userPlayerId: 1,
    teams: [{ id: 1, region: 'eu', playerIds: [1] }, { id: 2, region: 'eu' }],
    players: Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: 'P' + i, teamId: i ? 2 : 1, rating: 80 })) };
  const run = (formats, days) => {
    assert(R.setAuto(state, 1, 1, formats).ok);
    state.uxRanked.history = [];
    for (let i = 0; i < days; i++) {
      state.currentDate = new Date(Date.parse(state.currentDate + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
      state.uxRanked.worldDay = state.currentDate;
      R.daily(state);
      if (i === 4) state = JSON.parse(JSON.stringify(state));
    }
    return state.uxRanked.history.map((match) => match.format);
  };
  const all = run(['1v1', '2v2', '3v3'], 12);
  assert.deepStrictEqual(['1v1', '2v2', '3v3'].map((f) => all.filter((x) => x === f).length), [5, 5, 2], 'weighted rotation persists across days and save/load');
  const two = run(['1v1', '3v3'], 7);
  assert.deepStrictEqual(['1v1', '3v3'].map((f) => two.filter((x) => x === f).length), [5, 2], '3v3 is 60% less frequent with two modes');
  assert(run(['3v3'], 4).every((f) => f === '3v3'), '3v3-only settings use every configured game');
}
{
  const state = career('manager'), id = state.teams.find((t) => t.id === state.userTeamId).playerIds[0];
  assert(call(state, { a: 'auto', playerId: id, games: 5, formats: ['3v3'] }).ok);
  state.players = state.players.filter((p) => p.id === id);
  state.currentDate = '2030-01-01';
  R.daily(state);
  assert.strictEqual(state.uxRanked.auto[id].lastPlayed, 0);
  assert(/Not enough/.test(state.uxRanked.auto[id].error), 'failed matchmaking is reported');
}
{
  const state = career('manager'), club = state.teams.find((t) => t.id === state.userTeamId), id = club.playerIds[0];
  assert(call(state, { a: 'auto', playerId: id, games: 1, formats: ['1v1'] }).ok);
  club.playerIds = club.playerIds.filter((playerId) => playerId !== id);
  state.currentDate = '2030-01-01';
  R.daily(state);
  assert.strictEqual(state.uxRanked.auto[id].games, 0, 'auto-queue stops when a player leaves the club');
  assert(/active player/.test(state.uxRanked.auto[id].error));
}
{
  const state = career('player'), id = state.userPlayerId;
  assert(call(state, { a: 'prepare', format: '1v1', playerId: id }).ok);
  const fx = state.uxRanked.fixture, pending = JSON.stringify(state.uxRanked.pending);
  delete state.uxRanked.version;
  state.uxRanked.players[id] = { '1v1': 800 };
  assert(call(state, { a: 'auto', playerId: id, games: 1, formats: ['2v2'] }).ok);
  state.currentDate = '2030-01-01';
  state.uxRanked.resetThrough = state.currentDate;
  R.daily(state);
  assert.strictEqual(JSON.stringify(state.uxRanked.pending), pending, 'auto games preserve the queued manual match');
  assert(engine.applyUserResult(state, fx, { teamGoals: 2, oppGoals: 0 }).seriesOver);
  assert.strictEqual(state.uxRanked.history[1].sides[0][0].before, R.DUEL_START, 'legacy pending results use reset ratings');
  assert.strictEqual(state.uxRanked.history.length, 2);
}
{
  const players = Array.from({ length: 14 }, (_, i) => ({
    id: i + 1, name: 'P' + (i + 1), teamId: i < 2 ? 1 : 2, home: 'eu', rating: 80, season: { games: 0 }
  }));
  players[13].teamId = -1;
  players.push({ id: 15, name: 'Retired', teamId: 2, rating: 80, retired: true });
  players.push({ id: 16, name: 'Unknown', teamId: -1, rating: 80 });
  const state = { startDate: '2030-01-01', currentDate: '2030-01-01', userTeamId: 1, userPlayerId: 1, teams: [
    { id: 1, region: 'eu', playerIds: [1, 2] }, { id: 2, region: 'eu_b', playerIds: [] }
  ], players };
  const season = JSON.stringify(players.map((p) => p.season));
  const stats = R.worldDaily(state);
  assert.strictEqual(stats.length, 3);
  for (const row of stats) {
    assert.strictEqual(row.players.length, 12, 'active outsiders including free agents participate');
    assert(row.players.every((entry) => entry.played >= (row.format === '3v3' ? 2 : 5) && entry.played <= 100 && entry.played <= entry.target));
    assert(new Set(row.players.map((entry) => entry.target)).size > 1, 'daily targets vary by player');
    const start = row.format === '1v1' ? R.DUEL_START : R.START;
    assert(row.players.some((entry) => R.rating(state, entry.player.id, row.format) !== start));
  }
  const targets = (format) => new Map(stats.find((row) => row.format === format).players.map((entry) => [entry.player.id, entry.target]));
  const duels = targets('1v1'), doubles = targets('2v2'), triples = targets('3v3');
  for (const [id, target] of duels) {
    assert.strictEqual(doubles.get(id), target);
    assert.strictEqual(triples.get(id), Math.round(target * 0.4), 'each non-club player targets 60% fewer 3v3 games');
  }
  assert(!state.uxRanked.players[1] && !state.uxRanked.players[2], 'world games do not change club players');
  assert(state.uxRanked.worldErrors.some((error) => /no valid skill rating or matchmaking region/.test(error)));
  assert.deepStrictEqual(state.uxRanked.history, [], 'world games do not displace user match history');
  assert.strictEqual(JSON.stringify(players.map((p) => p.season)), season);
  const saved = JSON.stringify(state.uxRanked);
  assert.deepStrictEqual(R.worldDaily(state), []);
  assert.strictEqual(JSON.stringify(state.uxRanked), saved, 'world games run once per date');
}
{
  const state = { startDate: '2030-01-01', currentDate: '2030-01-01', userTeamId: 1, userPlayerId: 1,
    teams: [{ id: 1, region: 'eu', playerIds: [1] }, { id: 2, region: 'eu' }],
    players: Array.from({ length: 97 }, (_, i) => ({ id: i + 1, name: 'P' + i, teamId: i ? 2 : 1, rating: 80 })) };
  const stats = R.worldDaily(state);
  const played = (format) => stats.find((row) => row.format === format).players.reduce((sum, entry) => sum + entry.played, 0);
  for (const format of ['1v1', '2v2']) {
    assert(Math.abs(played('3v3') / played(format) - 0.4) < 0.03, 'actual world matches approximate the requested 3v3 frequency');
  }
  for (const [format, start, bonus] of [['1v1', 1200, 0.02], ['2v2', 1660, 0.035], ['3v3', 1660, 0.07]]) {
    const total = state.players.slice(1).reduce((sum, player) => sum + state.uxRanked.players[player.id][format], 0);
    assert(Math.abs(total - (96 * start + played(format) * bonus)) < 1e-6, 'every world playlist retains its fractional match bonuses');
  }
}
{
  const state = { startDate: '2030-01-01', currentDate: '2030-01-01', userTeamId: 1, userPlayerId: 1,
    teams: [{ id: 1, region: 'eu', playerIds: [1] }, { id: 2, region: 'na' }],
    players: [{ id: 1, name: 'User', teamId: 1, rating: 80 }, { id: 2, name: 'Solo', teamId: 2, rating: 80 }] };
  R.worldDaily(state);
  assert.strictEqual(state.uxRanked.worldErrors.length, 3, 'short regions report each unavailable playlist');
}
{
  const writes = [], ranked = {};
  const players = Array.from({ length: 12 }, (_, i) => ({ id: i + 2, name: 'P' + i, teamId: 2, rating: 80 }));
  for (const [i, player] of players.entries()) {
    let value = i < 6 ? 1000 + i : 2000 + i;
    const initial = value;
    ranked[player.id] = {};
    Object.defineProperty(ranked[player.id], '3v3', { enumerable: true, get: () => value, set: (next) => { writes.push({ id: player.id, initial }); value = next; } });
  }
  const state = { startDate: '2030-01-01', currentDate: '2030-01-01', userTeamId: 1, userPlayerId: 1,
    teams: [{ id: 1, region: 'eu', playerIds: [1] }, { id: 2, region: 'eu' }],
    players: [{ id: 1, name: 'User', teamId: 1, rating: 80 }].concat(players),
    uxRanked: { version: 3, players: ranked, history: [] } };
  R.worldDaily(state);
  const first = writes.slice(0, 6);
  assert.strictEqual(first.length, 6);
  assert(Math.max(...first.map((entry) => entry.initial)) - Math.min(...first.map((entry) => entry.initial)) === 5, 'daily matches group players with nearby MMR');
  const total = (entries) => entries.reduce((sum, entry) => sum + entry.initial, 0);
  assert.strictEqual(Math.abs(total(first.slice(0, 3)) - total(first.slice(3))), 1, 'daily matches balance the selected teams');
}
{
  const stub = { advance(state, random) {
    state.currentDate = new Date(Date.parse(state.currentDate + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
    state.randomValues.push(random());
    return { stopped: state.randomValues.length === 3 ? 'event' : 'day' };
  } };
  R.install(stub);
  const initial = { startDate: '2030-01-01', currentDate: '2030-01-01', userTeamId: 1, userPlayerId: 1, randomValues: [],
    teams: [{ id: 1, region: 'eu', playerIds: [1] }, { id: 2, region: 'eu' }],
    players: Array.from({ length: 13 }, (_, i) => ({ id: i + 1, name: 'P' + i, teamId: i ? 2 : 1, rating: 80 })) };
  const dayState = JSON.parse(JSON.stringify(initial)), nextState = JSON.parse(JSON.stringify(initial));
  const dayRand = rand(7), nextRand = rand(7);
  for (let i = 0; i < 3; i++) stub.advance(dayState, dayRand, 'day');
  assert.strictEqual(stub.advance(nextState, nextRand, 'next').stopped, 'event');
  assert.deepStrictEqual(nextState, dayState, 'next simulates every ranked day without consuming the career RNG');
  assert.notStrictEqual(R.rating(nextState, 2, '1v1'), R.DUEL_START, 'world simulation works without user auto settings');
}
{
  const initial = { startDate: '2029-10-01', currentDate: '2030-01-01', players: [
    { id: 1, name: 'User' }, { id: 2, name: 'Unranked' }, { id: 3, name: 'Retired', retired: true }
  ], uxRanked: { version: 3, players: { 1: { '1v1': 1200, '2v2': 3000, '3v3': 80 }, 3: { '1v1': 1300 } }, history: [{ date: '2029-12-31' }], pending: { format: '1v1' } } };
  const catchup = JSON.parse(JSON.stringify(initial));
  R.syncResets(initial);
  assert.strictEqual(initial.uxRanked.lastReset, '2030-01-01');
  assert(R.rating(initial, 1, '1v1') >= 1090 && R.rating(initial, 1, '1v1') <= 1110);
  assert.strictEqual(R.rating(initial, 1, '2v2'), 1660, 'ratings above the cap reset to 1660');
  assert.strictEqual(R.rating(initial, 1, '3v3'), 0, 'ratings never go below zero');
  assert(R.rating(initial, 2, '1v1') >= 1090 && R.rating(initial, 2, '1v1') <= 1110, 'unranked players are reset too');
  assert(R.rating(initial, 3, '1v1') >= 1190 && R.rating(initial, 3, '1v1') <= 1210, 'retired players are reset too');
  const reductions = [1, 2, 3].map((id) => (id === 3 ? 1300 : 1200) - R.rating(initial, id, '1v1'));
  assert(new Set(reductions).size > 1, 'random reductions vary between players');
  assert.deepStrictEqual(initial.uxRanked.history, [{ date: '2029-12-31' }]);
  assert.deepStrictEqual(initial.uxRanked.pending, { format: '1v1' });
  let saved = JSON.stringify(initial);
  R.syncResets(initial);
  assert.strictEqual(JSON.stringify(initial), saved, 'the same reset is not repeated');
  for (const date of ['2030-03-31', '2030-04-01', '2030-07-01']) {
    const before = R.rating(initial, 1, '1v1');
    initial.currentDate = date;
    R.syncResets(initial);
    const change = before - R.rating(initial, 1, '1v1');
    if (date === '2030-03-31') assert.strictEqual(change, 0, 'no reset before the quarter');
    else assert(change >= 90 && change <= 110, 'each quarter subtracts 90–110 MMR');
  }
  catchup.currentDate = '2030-07-01';
  R.syncResets(catchup);
  assert.deepStrictEqual(catchup.uxRanked, initial.uxRanked, 'catch-up applies each missed reset exactly once');
  saved = JSON.stringify(catchup);
  const loaded = JSON.parse(saved);
  R.syncResets(loaded);
  assert.strictEqual(JSON.stringify(loaded), saved, 'reset tracking survives save and reload');
  const invalid = { startDate: 'bad', currentDate: '2030-01-01', players: [] };
  assert(/invalid/.test(engine.placeBet(invalid, 'uxrank:{"a":"sync"}').error));
  assert(!invalid.uxRanked, 'invalid dates do not mutate ranked data');
  const duplicate = { startDate: '2029-12-01', currentDate: '2030-01-01', players: [{ id: 1 }, { id: 1 }] };
  assert(/duplicated/.test(engine.placeBet(duplicate, 'uxrank:{"a":"sync"}').error));
  assert(!duplicate.uxRanked, 'invalid player IDs cannot cause partial or duplicate resets');
}
{
  const stub = { advance(state) { state.currentDate = '2030-04-01'; return { stopped: 'day' }; } };
  R.install(stub);
  const state = { startDate: '2030-03-31', currentDate: '2030-03-31', userTeamId: 1, userPlayerId: 1,
    teams: [{ id: 1, region: 'eu', playerIds: [1] }], players: [{ id: 1, name: 'User', teamId: 1, rating: 80 }] };
  stub.advance(state, rand(1), 'day');
  assert.strictEqual(state.uxRanked.lastReset, '2030-04-01', 'advancing into a new quarter triggers the reset');
  assert(R.rating(state, 1, '1v1') >= 1090 && R.rating(state, 1, '1v1') <= 1110);
}
console.log('ranked queues ok');

{
  const state = career('manager'), club = state.teams.find((t) => t.id === state.userTeamId), id = club.playerIds[0];
  assert(!call(state, { a: 'auto', playerId: id, games: 5, formats: ['1v1'], maxFatigue: 101 }).ok);
  assert(call(state, { a: 'auto', playerId: id, games: 100, formats: ['1v1'], maxFatigue: 10 }).ok);
  state.currentDate = '2030-01-01';
  R.daily(state);
  const config = state.uxRanked.auto[id], player = state.players.find((p) => p.id === id);
  assert(config.lastPlayed > 0 && config.lastPlayed < 100, 'games stop at the fatigue limit: ' + config.lastPlayed);
  assert(player.uxFitness.fatigue <= 10);
  assert(call(state, { a: 'auto-squad', games: 3, formats: ['2v2'], maxFatigue: 20 }).ok);
  assert(club.playerIds.every((pid) => state.uxRanked.auto[pid] && state.uxRanked.auto[pid].maxFatigue === 20), 'whole squad gets the setting');
}
