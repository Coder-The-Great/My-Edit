'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const state = {
  season: 2, startDate: '2026-10-01', currentDate: '2028-01-15',
  events: [{ id: 1, kind: 'open', startDate: '2027-11-01' }, { id: 2, kind: 'worlds', startDate: '2028-09-01' }]
};
const events = state.events.concat([
  { id: 10, ctEv: true, defId: 'annual', kind: 'custom', name: 'Annual', startDate: '2026-12-01' },
  { id: 11, ctEv: true, defId: 'annual', kind: 'custom', name: 'Annual', startDate: '2027-12-01' },
  { id: 12, ctEv: true, defId: 'annual', kind: 'custom', name: 'Annual', startDate: '2028-12-01' },
  { id: 13, kind: 'custom', name: 'Spring', startDate: '2028-03-01' },
  { id: 14, kind: 'kickoff', season: 1, startDate: '2027-12-02' },
  { id: 15, kind: 'invite', club: true, startDate: '2028-04-01' },
  { id: 16, kind: 'scrim', scrim: true, startDate: '2028-01-20' },
  { id: 17, kind: 'show', club: true, startDate: '2028-01-20' },
  { id: 18, kind: 'smatch', club: true, startDate: '2028-01-20' },
  { id: 19, kind: 'duel', startDate: '2028-01-20' }
]);
const context = {
  C: () => state, calEventList: () => events.slice(),
  calendarBigHtml() {
    const legend = context.calEventList().map((e) => e.id).join();
    return legend + '|' + context.calEventList().length;
  },
  render() {}
};
context.window = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'ux-calendar-year-ui.js'), 'utf8'), context);
assert.strictEqual(vm.runInContext('calendarBigHtml()', context), '1,2,11,13,15|12', 'only current-season tournaments appear in the legend; other calendar reads retain all events');
assert.strictEqual(vm.runInContext('calEventList().length', context), 12, 'other screens retain all events');
state.currentDate = '2028-09-15';
assert.strictEqual(vm.runInContext('calendarBigHtml()', context), '1,2,11,13,15|12', 'the season legend stays the same when the displayed date changes');

state.season = 3;
state.events = [{ id: 3, kind: 'open', startDate: '2028-11-01' }];
events.push(state.events[0]);
assert.strictEqual(vm.runInContext('calendarBigHtml()', context), '12,3|13', 'the legend changes with the season');

state.events = [];
state.baseTournaments = { nativeEvents: [{ startDate: '2028-11-01' }] };
events.pop();
assert.strictEqual(vm.runInContext('calendarBigHtml()', context), '12|12', 'disabled official tournaments still provide the season dates');

state.season = 1;
state.startDate = '2026-10-01';
state.events = [{ id: 20, kind: 'open', startDate: '2027-01-15' }];
state.baseTournaments = null;
events.splice(0, events.length, state.events[0],
  { id: 21, kind: 'custom', startDate: '2026-10-05' },
  { id: 22, kind: 'custom', startDate: '2026-09-30' },
  { id: 23, kind: 'custom', startDate: '2027-12-15' });
assert.strictEqual(vm.runInContext('calendarBigHtml()', context), '20,21|4', 'the first season includes tournaments before its first official event, but not before the career');
console.log('calendar season legend ok');
