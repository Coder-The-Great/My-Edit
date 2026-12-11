'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test } = require('node:test');

test('custom watch controls refresh the career and open the tournament selector', async () => {
  const listeners = {}, calls = [];
  const career = {
    season: 1, currentDate: '2027-01-02', userTeamId: 1, events: [], regions: [],
    teams: [{ id: 2, name: 'Alpha', playerIds: [1, 2, 3] }, { id: 3, name: 'Beta', playerIds: [4, 5, 6] }],
    fixtures: [{ id: 90, ctId: 5, homeId: 2, awayId: 3, date: '2027-01-02' },
      { id: 91, ctId: 5, homeId: 2, awayId: 3, date: '2027-01-02' }]
  };
  const page = {
    S: { career }, window: {}, leagueView: 'utournaments', bigList: null, officeOpen: true, windowJustOpened: false,
    BIG_LISTS: { season: { tabs: () => [], render: () => '' } }, homeHtml: () => '<main>Home</main>',
    C: () => page.S.career, teamById: () => null, tl: (s) => s, esc: String, render() {},
    document: { createElement: () => ({}), head: { appendChild() {} }, addEventListener: (type, fn) => { listeners[type] = fn; } }
  };
  page.window.hub = {
    async placeBet(payload) {
      const request = JSON.parse(payload.kind.slice('uxwatch:'.length));
      calls.push(request);
      if (request.a === 'custom-mode') career.uxWatchCustom = request.enabled;
      if (request.a === 'watch') career.uxWatchFixtureId = 90;
      if (request.a === 'simulate-custom') career.fixtures[1].played = true;
      return { ok: true, career, enabled: request.enabled, fixtureId: 90 };
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'ux-tournaments-ui.js'), 'utf8'), page);
  const click = (selector) => listeners.click({
    target: { closest: (candidate) => candidate === selector ? {} : null },
    preventDefault() {}, stopImmediatePropagation() {}
  });
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  click('[data-ut-watch-mode]');
  await flush();
  assert.strictEqual(calls[0].enabled, true);
  assert(page.homeHtml().includes('Custom tournament matches are paused'));
  click('[data-ut-watch-open]');
  assert.strictEqual(page.bigList, 'season');
  assert.strictEqual(page.leagueView, 'utournaments');
  assert(page.BIG_LISTS.season.render().includes('Alpha vs Beta'));
  listeners.change({ target: { dataset: { utWatchSelect: '' }, value: '90' } });
  click('[data-ut-watch-queue]');
  await flush();
  assert.strictEqual(calls[1].fixtureId, '90');
  assert(page.BIG_LISTS.season.render().includes('Watch live'));
  click('[data-ut-watch-simulate]');
  await flush();
  assert(page.homeHtml().includes('matches are paused'));
  career.fixtures[0].played = true;
  assert(!page.homeHtml().includes('matches are paused'));
});
