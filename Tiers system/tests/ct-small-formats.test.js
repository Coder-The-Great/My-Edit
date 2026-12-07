'use strict';
const assert = require('assert');
const path = require('path');
const APP = path.join(__dirname, '..', '..', 'app_extracted');
const events = require(path.join(APP, 'engine', 'events.js'));
const real = require(path.join(APP, 'data', 'rlcs-2027.json'));
const engine = require('../src/engine/btier-state').wrapEngine(require(path.join(APP, 'engine', 'league.js')), { events });
const F = require('../src/engine/ct-format');
const addDays = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
let seed = 42;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const start = engine.careerStartFor(2027);

for (const format of ['1v1', '2v2']) {
  const n = format === '1v1' ? 1 : 2;
  const def = { id: 't1', name: format + ' Cup', format, teams: 4, mine: true,
    stages: [{ type: 'single', bestOf: 3, start: addDays(start, 5), end: addDays(start, 7), advance: 1 }] };
  assert.strictEqual(F.cleanTournaments([def]).valid[0].format, format);
  let state = engine.generateLeague({ teamName: 'Team Vitality', real: { ...real, customTournaments: [def] }, startDate: start, calendar: 'rlcs', economy: 'real' }, rand);
  let played = 0;
  for (let day = 0; day < 15; day++) {
    state.currentDate = addDays(start, day);
    engine.customTournaments.step(state, rand);
    for (const fx of state.fixtures.filter((f) => f.ctId != null && !f.played)) {
      assert.strictEqual(fx.ctFormat, format);
      assert.strictEqual(fx.fmt, format);
      assert.strictEqual(engine.sideLineup(state, fx).length, n);
      assert.strictEqual(engine.lineupFor(state, engine.teamById(state, fx.homeId === state.userTeamId ? fx.awayId : fx.homeId), fx).length, n);
      if (!played++) {
        engine.applyUserResult(state, fx, { teamGoals: 3, oppGoals: 1 }, rand);
        assert.strictEqual(fx.games[0].homeLines.length, n);
        assert.strictEqual(fx.games[0].awayLines.length, n);
        assert(!state.players.some((p) => p.absence && p.absence.until === '9999-12-31'));
        const before = fx.games.length;
        if (!fx.played) {
          engine.simulateNextGame(state, fx, rand);
          assert.strictEqual(fx.games.length, before + 1, 'single-game simulation plays one game');
        }
      }
      if (!fx.played) engine.simulateFixture(state, fx, rand);
      assert(fx.games.every((g) => g.homeLines.length === n && g.awayLines.length === n));
    }
    if (day === 6) state = JSON.parse(JSON.stringify(state));
  }
  const event = state.customTournaments.events[0];
  assert(played > 0 && event.status === 'done' && !event.skipped, format + ' tournament completes');
}
{
  const def = { id: 't1', name: 'Unavailable Cup', format: '2v2', teams: 4, mine: true,
    stages: [{ type: 'single', bestOf: 3, start: addDays(start, 5), end: addDays(start, 7), advance: 1 }] };
  const state = engine.generateLeague({ teamName: 'Team Vitality', real: { ...real, customTournaments: [def] }, startDate: start, calendar: 'rlcs', economy: 'real' }, rand);
  for (const p of state.players) p.absence = { until: addDays(start, 30) };
  state.currentDate = addDays(start, 5);
  engine.customTournaments.step(state, rand);
  assert(state.customTournaments.events[0].skipped, 'a match without enough fit players calls off the event');
  assert(state.inbox.some((m) => /called off/.test(m.title) && /fit players/.test(m.body)), 'the cancellation explains the reason');
}
{
  const state = engine.generateLeague({ mode: 'player', teamName: 'Team Vitality', real, startDate: start, calendar: 'rlcs', economy: 'real',
    player: { name: 'Tester', nation: 'England', age: 18 } }, rand);
  const own = engine.teamById(state, state.userTeamId);
  const other = state.teams.find((t) => t.id !== own.id && t.region === own.region && t.playerIds.length >= 3);
  const teammate = own.playerIds.find((id) => id !== state.userPlayerId);
  engine.uxClub.rpc(state, JSON.stringify({ a: 'lineup', fmt: '1v1', ids: [teammate] }));
  const sq = engine.uxScrims.tournamentSquads(state, { ctFormat: '1v1', homeId: other.id, awayId: own.id });
  assert(sq && sq.away.includes(state.userPlayerId), 'player career uses the user player even if a teammate is selected');
}
assert(F.cleanTournaments([{ name: 'Bad', teams: 2, format: '4v4', stages: [{ type: 'single', start, end: start }] }]).errors.some((x) => /choose 3v3/.test(x)));
console.log('custom small formats ok');
