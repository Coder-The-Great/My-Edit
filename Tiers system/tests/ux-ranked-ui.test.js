'use strict';
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const R = require('../src/engine/ux-ranked');
const source = fs.readFileSync(require('path').join(__dirname, '..', 'src', 'ui', 'ux-ranked-ui.js'), 'utf8');

async function check(mode) {
  const career = {
    mode, userPlayerId: 1, userTeamId: 10, startDate: '2027-01-01', currentDate: '2027-01-01', nextId: 100, fixtures: [],
    teams: [{ id: 10, region: 'eu', playerIds: [1, 2] }, { id: 11, region: 'eu', playerIds: [3, 4, 5, 6, 7] }],
    players: Array.from({ length: 7 }, (_, i) => ({ id: i + 1, name: 'P' + (i + 1), teamId: i < 2 ? 10 : 11, rating: 70 }))
  };
  const listeners = {}, events = {}, context = {
    S: { career }, C: () => career, __rankedRules: R,
    notificationsCardHtml: () => '<div class="card"><div>Notifications</div></div>',
    showModal: (html) => { context.modal = html; }, closeModal: () => { context.modal = ''; },
    showToast: (text) => { context.toast = text; },
    render() { if (career.pendingMatch != null) assert(career.fixtures.some((f) => f.id === career.pendingMatch)); }, tl: (s) => s, esc: (s) => String(s),
    document: { addEventListener: (type, fn) => { (listeners[type] || (listeners[type] = [])).push(fn); } },
    hub: { on: (name, fn) => { events[name] = fn; }, getState: async () => ({ career }), placeBet: async ({ kind }) => {
      const request = JSON.parse(kind.slice(7));
      const result = request.a === 'sync' ? R.syncResets(career) : request.a === 'prepare' ? R.prepare(career, request.format, request.playerId, () => 0) : request.a === 'auto' ? R.setAuto(career, request.playerId, request.games, request.formats) : R.queue(career, request.format, request.playerId, () => 0);
      return Object.assign({ career }, result);
    } },
    console
  };
  context.window = context;
  vm.runInNewContext(source, context);
  assert(context.notificationsCardHtml().includes('data-ranked="open"'));
  const click = async (dataset) => listeners.click[0]({ target: { closest: () => ({ dataset }) }, preventDefault() {}, stopImmediatePropagation() {} });
  await click({ ranked: 'open' });
  assert(context.modal.includes('Ranked MMR resets every January, April, July and October.'));
  assert(context.modal.includes('Grand Champion I Division III · 1200 MMR'));
  assert.strictEqual(context.modal.includes('id="ranked-player"'), mode === 'manager');
  if (mode === 'manager') listeners.change[0]({ target: { id: 'ranked-player', value: '2' } });
  listeners.input[0]({ target: { id: 'ranked-games', value: '3' } });
  await click({ ranked: 'auto-format', format: '1v1' });
  await click({ ranked: 'auto-format', format: '3v3' });
  await click({ ranked: 'auto' });
  const configured = career.uxRanked.auto[mode === 'manager' ? 2 : 1];
  assert.strictEqual(configured.games, 3);
  assert.strictEqual(configured.formats.join(','), '1v1,3v3');
  await click({ ranked: 'view', view: 'board' });
  assert(context.modal.includes('Global Top 100') && context.modal.includes('P7'));
  assert(context.modal.includes('Grand Champion I Division III'), '1v1 leaderboard uses 1v1 ranks');
  await click({ ranked: 'format', format: '2v2' });
  assert(context.modal.includes('Grand Champion II Division III'), '2v2 leaderboard uses 2v2 ranks');
  career.uxRanked.worldErrors = ['na: not enough active non-club players for 3v3.'];
  await click({ ranked: 'view', view: 'queue' });
  assert(context.modal.includes('not enough active non-club players for 3v3'), 'world matchmaking errors are visible');
  assert(context.modal.includes('Other players take ranked rest days when tired'));
  assert(context.modal.includes('3v3 is played 60% less often'), 'weighted rotation is explained');
  await click({ ranked: 'format', format: '3v3' });
  assert(context.modal.includes('Grand Champion II Division III · 1660 MMR'));
  await click({ ranked: 'queue' });
  assert(context.modal.includes('Won') && context.modal.includes('3v3'));
  await click({ ranked: 'format', format: '1v1' });
  assert(context.modal.includes('Grand Champion I Division III · 1200 MMR'));
  assert(!context.modal.includes('Supersonic Legend'), 'match results use their own playlist thresholds');
  assert.strictEqual(career.uxRanked.history[0].sides[0][0].id, mode === 'manager' ? 2 : 1);
  await click({ ranked: 'format', format: '3v3' });
  await click({ ranked: 'prepare' });
  assert(context.modal.includes('data-action="launch-match"') && context.modal.includes('Ready to play'));
  career.pendingMatch = career.uxRanked.fixture.id;
  context.render();
  assert.strictEqual(career.fixtures.length, 0, 'temporary match is not added to season fixtures');
  listeners.click[1]({ target: { closest: () => ({ dataset: { id: String(career.pendingMatch) } }) }, preventDefault() {}, stopImmediatePropagation() {} });
  assert(context.toast.includes('community bots'), 'basic bot fallback is blocked');
  career.pendingMatch = null;
  await events['match-recorded']({ fixtureId: career.uxRanked.fixture.id });
  assert(context.modal.includes('Ranked queues'), 'ranked result opens after recording');
  career.currentDate = '2027-04-01';
  await click({ ranked: 'open' });
  assert.strictEqual(career.uxRanked.lastReset, '2027-04-01', 'opening ranked applies and saves a due reset');
  assert(context.modal.includes('Last reset: 2027-04-01'));
  assert(career.uxRanked.pending, 'sync preserves a pending match');
}
Promise.all([check('manager'), check('player')]).then(() => console.log('ranked UI ok')).catch((e) => { console.error(e); process.exitCode = 1; });
