'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let click;
const teams = [
  { name: 'A', players: ['One', 'Two', 'Three'].map((name) => ({ name, ref: 'r:A|' + name })) },
  { name: 'B', players: ['Four', 'Five', 'Six'].map((name) => ({ name, ref: 'r:B|' + name })) }
];
const page = {
  window: {}, document: { addEventListener: (type, fn) => { if (type === 'click') click = fn; } },
  wEd: { base: [{ teams }], freeAgents: [{ name: 'Seven', ref: 'f:Seven' }], world: { players: [], rosters: {} } },
  wTeam: 'A', wPick: { team: 'A', slot: 3 }, wQuery: '', render() {}, wSaveSoon() {},
  openWorld: async () => {}, wAssign() {}, wPickHtml: () => 'replace', wPickListHtml: () => '',
  wTeamPanelHtml: () => '<div class="wed-squad"><button class="btn ghost sm" data-action="w-slot" data-slot="0">Replace</button></div>',
  wBaseTeam(name) { return teams.find((t) => t.name === name); },
  wOfficialRoster(name) { return page.wBaseTeam(name).players.map((p) => p.ref); },
  wRoster(name) { return (page.wEd.world.rosters[name] || page.wOfficialRoster(name)).slice(); },
  wSetRoster(name, refs) { page.wEd.world.rosters[name] = refs; },
  wPlacement() { const m = new Map(); for (const t of teams) page.wRoster(t.name).forEach((ref, slot) => m.set(ref, { team: t.name, slot })); return m; },
  wPlayerView(ref) { return teams.flatMap((t) => t.players).concat(page.wEd.freeAgents).find((p) => p.ref === ref); },
  wTeamName: (name) => name, wFaceHtml: () => '', tl: (s, args) => s.replace('{club}', args ? args.club : ''), esc: (s) => String(s)
};
vm.createContext(page);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'world-ui.js'), 'utf8'), page);
assert(page.wTeamPanelHtml().includes('Add player'));
assert(page.wPickHtml().includes('Add a player to A'));
page.wAssign('A', 3, 'r:B|Four');
page.wAssign('A', 4, 'f:Seven');
assert.deepStrictEqual(page.wRoster('A'), ['r:A|One', 'r:A|Two', 'r:A|Three', 'r:B|Four', 'f:Seven']);
assert.deepStrictEqual(page.wRoster('B'), ['r:B|Five', 'r:B|Six']);
assert(!page.wTeamPanelHtml().includes('Add player'), 'a full squad has no add button');
function action(actionName, data) {
  click({ target: { closest: () => ({ dataset: { action: actionName, ...data } }) }, preventDefault() {}, stopImmediatePropagation() {} });
}
action('ux-world-remove', { slot: '0' });
assert(page.wEd.world.releasedPlayers.includes('r:A|One'));
assert(!page.wRoster('A').includes('r:A|One'));
action('ux-world-delete', { ref: 'r:B|Five' });
assert(page.wEd.world.removedPlayers.includes('r:B|Five'));
assert(!page.wRoster('B').includes('r:B|Five'));
action('ux-world-restore', { ref: 'r:B|Five' });
assert(!page.wEd.world.removedPlayers.includes('r:B|Five'));
assert(page.wEd.world.releasedPlayers.includes('r:B|Five'));
while (page.wRoster('A').length) action('ux-world-remove', { slot: '0' });
assert.deepStrictEqual(page.wRoster('A'), [], 'a squad can be emptied');
console.log('world roster UI ok');
