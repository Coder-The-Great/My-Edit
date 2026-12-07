'use strict';
const assert = require('assert');
const path = require('path');
const app = path.join(__dirname, '..', '..', 'app_extracted');
const events = require(path.join(app, 'engine', 'events.js'));
const real = require(path.join(app, 'data', 'rlcs-2027.json'));
const R = require('../src/engine/ux-ranked');
const engine = require('../src/engine/btier-state').wrapEngine(require(path.join(app, 'engine', 'league.js')), { events });
let seed = 3;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
let state = engine.generateLeague({ teamName: 'Team Vitality', real, startDate: engine.careerStartFor(2027), calendar: 'rlcs', economy: 'real' }, rand);
state.startDate = state.currentDate = '2026-10-01';
const start = Date.parse(state.startDate + 'T12:00:00Z');
const targets = { '1v1': 1900, '2v2': 3000, '3v3': 2200 };
const ends = new Set(['2026-12-31', '2027-03-31', '2027-06-30', '2027-09-30']);
for (let day = 0; day < 365; day++) {
  state.currentDate = new Date(start + day * 86400000).toISOString().slice(0, 10);
  R.worldDaily(state);
  if (ends.has(state.currentDate)) for (const [format, target] of Object.entries(targets)) {
    const top = R.leaderboard(state, format)[0].mmr;
    assert(Math.abs(top - target) <= target * 0.1, state.currentDate + ' ' + format + ' top MMR ' + top);
  }
  if (day === 183) state = JSON.parse(JSON.stringify(state));
}
console.log('ranked calibration ok');
