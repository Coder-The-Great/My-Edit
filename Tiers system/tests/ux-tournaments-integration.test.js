'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const APP = path.join(__dirname, '..', '..', 'app_extracted');
const events = require(path.join(APP, 'engine', 'events.js'));
const real = require(path.join(APP, 'data', 'rlcs-2027.json'));
const engine = require('../src/engine/btier-state').wrapEngine(require(path.join(APP, 'engine', 'league.js')), { events });
let seed = 5;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const state = engine.generateLeague({ teamName: 'Team Vitality', real, startDate: engine.careerStartFor(2027), calendar: 'rlcs', economy: 'real' }, rand);
for (let i = 0; i < 1000 && state.events[0].stage !== 'done'; i++) {
  const result = engine.advance(state, rand, 'next');
  if (result.stopped === 'matchday') {
    const fixture = engine.fixtureById(state, result.fixtureId);
    if (fixture && !fixture.played) { engine.simulateFixture(state, fixture, rand); engine.nextUserSeries(state, rand, fixture.id); }
  }
}
assert.strictEqual(state.events[0].stage, 'done');
const shadow = state.regionEvents.na.find((e) => e.kind === 'open' && e.startDate === state.events[0].startDate);
const swiss = state.uxMajors.events.find((e) => e.swiss && e.region === 'na' && e.openId === state.events[0].id);
assert(shadow && swiss && swiss.sw.every((g) => g.sw.log.length));

let change;
const page = {
  window: {}, C: () => state, leagueView: 'utournaments', BIG_LISTS: { season: { tabs: () => [], render: () => '' } },
  teamById: (id) => engine.teamById(state, id), tl: (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => v && v[k] != null ? v[k] : m),
  esc: (s) => String(s).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';'),
  document: { createElement: () => ({}), head: { appendChild() {} }, addEventListener: (type, f) => { if (type === 'change') change = f; } }, render() {}
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'ux-tournaments-ui.js'), 'utf8'), page);
const select = (field, value) => change({ target: { dataset: { ut: field }, value }, stopImmediatePropagation() {} });
select('region', 'na');
select('event', 'base:na:' + shadow.id);
const bracket = page.BIG_LISTS.season.render(), played = shadow.slots.find((s) => s.winner != null);
assert(bracket.includes(page.esc(engine.teamById(state, played.teamA).name)), 'shadow match is displayed');
assert(bracket.includes('<b>' + played.winsW + '</b>') && bracket.includes('<b>' + played.winsL + '</b>'), 'real score is displayed');
select('event', 'extra:na:' + swiss.id);
const swissView = page.BIG_LISTS.season.render(), winner = swiss.sw[0].sw.log[0][1];
assert(swissView.includes(page.esc(engine.teamById(state, winner).name)) && swissView.includes('Round 1'), 'real Swiss rounds are displayed');
const cup = state.intl.cups[0], nationId = cup.groups[0].teamIds[0], nation = state.intl.nations.find((n) => n.id === nationId);
select('event', 'international::' + cup.id);
assert(page.BIG_LISTS.season.render().includes(page.esc(nation.name)), 'real World Cup group draw is displayed');
console.log('ux-tournaments integration ok');
