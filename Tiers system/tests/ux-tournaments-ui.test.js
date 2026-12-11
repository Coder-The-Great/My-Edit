'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const state = {
  userRegion: 'eu', regions: [{ id: 'eu', name: 'Europe' }, { id: 'na', name: 'North America' }, { id: 'sam', name: 'South America' }],
  events: [{ id: 1, kind: 'open', index: 1, name: 'Open 1', startDate: '2027-01-01', stage: 'done', slots: [] },
    { id: 2, kind: 'major', name: 'Major', startDate: '2027-02-01', stage: 'pending', slots: [] }],
  regionEvents: { na: [{ id: 3, kind: 'open', index: 1, name: 'Open 1', startDate: '2027-01-01', stage: 'done',
    groups: [{ prefix: 'E3A', letter: 'A' }], slots: [
      { id: 'E3A-open', teamA: 10, teamB: 11, winner: 11, winsW: 3, winsL: 1 },
      { id: 'E3A-final', a: { from: 'E3A-open' }, teamA: 11, teamB: null }
    ] }] },
  uxMajors: { events: [{ id: 4, swiss: true, name: 'NA Swiss', region: 'na', startDate: '2026-12-30',
    sw: [{ key: 'A', sw: { log: [[0, 10, 11], [1, 11, 10]] } }] },
    { id: 5, swiss: true, name: 'Old Swiss', region: 'na', startDate: '2026-12-29', sw: [{ key: 'B', sw: {} }] }] },
  tierB: { regions: [{ id: 'eu_b', name: 'Europe B' }], cups: [{ name: 'B Cup', region: 'eu_b', startDate: '2027-01-01', slots: [] }] },
  duels: { events: [{ id: 7, name: '1v1', regionId: 'na', startDate: '2027-01-01', slots: [] }] },
  intl: { nations: [{ id: 100, name: 'France' }, { id: 101, name: 'Canada' }], cups: [{ id: 9, name: 'World Cup',
    groups: [{ id: 'A', teamIds: [100, 101] }], slots: [{ id: 'A-1', group: 'A', md: 1, a: { seed: 0 }, b: { seed: 1 } }] }] },
  customTournaments: { events: [{ id: 8, name: 'Custom', startDate: '2027-01-05' }] },
  uxClub: { shows: [{ id: 10, name: 'Showdown', done: true, result: { rounds: [[{ a: 'Player A', b: 'Player B', winner: 'Player B', sa: 1, sb: 3 }]] } }] }, fixtures: []
};
let listener, renders = 0;
const page = {
  window: {}, C: () => state, leagueView: 'fixtures',
  BIG_LISTS: { season: { tabs: () => [['fixtures', 'Events']], render: () => 'original' } },
  leagueBodyHtml: () => 'original body', teamById: (id) => ({ 10: { name: 'Alpha & Co' }, 11: { name: 'Beta' } })[id],
  tl: (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => vars && vars[k] != null ? vars[k] : m),
  esc: (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
  document: { createElement: () => ({}), head: { appendChild() {} }, addEventListener: (type, fn) => { if (type === 'change') listener = fn; } },
  render: () => { renders++; }, calEventById: (id) => id === 8 ? { id, ctEv: true } : null,
  eventPanelHtml: () => '<div>custom stages</div>'
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'ux-tournaments-ui.js'), 'utf8'), page);
assert(page.BIG_LISTS.season.tabs().some((x) => x[0] === 'utournaments'));
assert.strictEqual(page.BIG_LISTS.season.render(), 'original');
page.leagueView = 'utournaments';
const choose = (field, value) => listener({ target: { dataset: { ut: field }, value }, stopImmediatePropagation() {} });
let html = page.BIG_LISTS.season.render();
for (const label of ['North America', 'Europe B', '1v1', 'Custom', 'Major', 'World Cup']) assert(html.includes(label), label);
const originalEvents = state.events;
state.events = [];
state.userTeamId = 12;
state.teams = [
  { id: 10, name: 'Alpha & Co', playerIds: [1, 2, 3] },
  { id: 11, name: 'Beta', playerIds: [4, 5, 6] },
  { id: 12, name: 'My Club', playerIds: [7, 8, 9] }
];
state.fixtures = [
  { id: 101, homeId: 10, awayId: 11, date: '2027-01-03' },
  { id: 102, homeId: 10, awayId: 12, date: '2027-01-03' }
];
html = page.BIG_LISTS.season.render();
assert(html.includes('Alpha &amp; Co vs Beta'), 'watch panel renders eligible matches without official events');
assert(!html.includes('Alpha &amp; Co vs My Club'), 'watch panel excludes the user club');
state.events = originalEvents;
state.fixtures = [];
choose('region', 'na');
choose('event', 'base:na:3');
html = page.leagueBodyHtml();
assert(html.includes('Alpha &amp; Co') && html.includes('Beta') && html.includes('Round 2'));
assert(html.includes('<b>1</b>') && html.includes('<b>3</b>'), 'shadow scores follow the winner');
choose('event', 'extra:na:4');
html = page.BIG_LISTS.season.render();
assert(html.includes('Round 1') && html.includes('Round 2') && html.includes('Alpha &amp; Co'), 'Swiss round history');
choose('event', 'extra:na:5');
assert(page.BIG_LISTS.season.render().includes('match history is no longer available'));
choose('region', 'sam');
choose('event', 'base:sam:1');
assert(page.BIG_LISTS.season.render().includes('regional bracket is no longer available'));
choose('region', '');
choose('event', 'custom::8');
assert(page.BIG_LISTS.season.render().includes('custom stages'));
choose('event', 'international::9');
html = page.BIG_LISTS.season.render();
assert(html.includes('France') && html.includes('Canada'), 'international group draw resolves its seeds');
choose('event', 'show::10');
assert(page.BIG_LISTS.season.render().includes('Player B'), 'hosted showdown rounds use player names');
state.uxClub.shows[0].result = null;
state.uxClub.shows[0].done = false;
state.uxClub.shows[0].live = { rounds: [], alive: [{ id: 'a', name: 'Player A' }, { id: 'b', name: 'Player B' }], cur: { pairs: [{ a: 'a', b: 'b', sa: null, sb: null }] } };
html = page.BIG_LISTS.season.render();
assert(html.includes('Player A') && html.includes('Player B') && !html.includes('The draw has not been made yet.'), 'current showdown pairing is shown before its result');
assert(renders > 0);
state.season = 3;
state.seasonHistory = [{ season: 2, endDate: '2026-11-15' }, { season: 1, endDate: '2025-11-15' }];
state.uxMajors.events.push({ id: 11, name: 'Archived Major', startDate: '2026:04- 01' });
page.window.hub = { getSeasonHistory: async () => ({ ok: true, record: { events: [], teams: [] } }) };
choose('season', '2');
html = page.BIG_LISTS.season.render();
assert(html.includes('Loading'), 'past season history is requested: ' + html);
setImmediate(() => {
  html = page.BIG_LISTS.season.render();
  assert(html.includes('Archived Major'), 'past season includes tournaments whose dates use the game date format');
  console.log('ux-tournaments-ui ok');
});
