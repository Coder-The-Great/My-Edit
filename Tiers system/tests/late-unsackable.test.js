'use strict';
const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const lateManager = require('../src/engine/late-manager');
const playerExtras = require('../src/engine/player-extras');

function makeEngine() {
  const engine = {
    generateLeague() {
      return {
        currentDate: '2027-01-01', season: 4, userTeamId: 1, userRegion: 'eu', teams: [{ id: 1, name: 'Club', region: 'eu' }],
        events: [], inbox: [], nextId: 1, managerPast: { series: 0, won: 0 }, boardPressure: 0
      };
    },
    teamById(state, id) { return state.teams.find((team) => team.id === id); },
    playerById() { return null; },
    boardSummary() { return { sackAt: 6 }; },
    advance(state) {
      state.sacked = true; state.sackedReason = 'Dismissed by the board.'; state.boardPressure = 6;
      state.inbox.push({ id: state.nextId++, title: 'You have been sacked' });
      return { stopped: 'day' };
    },
    startNextSeason(state) {
      state.sacked = true; state.sackedReason = 'Dismissed at rollover.'; state.boardPressure = 6;
      state.inbox.push({ id: state.nextId++, title: 'You have been sacked' });
    },
    placeBet() { return { ok: true }; }
  };
  lateManager.install(engine);
  playerExtras.install(engine, () => engine);
  return engine;
}

async function main() {
  const engine = makeEngine();
  const open = engine.openToPlayer(() => ({ ok: false, error: 'The game handler should not run.' }));
  assert.deepStrictEqual(open(null, { kind: 'uxc:' + JSON.stringify({ a: 'newmanager', unsackable: 1 }) }), { ok: true });
  assert.deepStrictEqual(open(null, { kind: 'uxc:{"a":"newmanager","unsackable":2}' }), { ok: false, error: 'Bad request.' });
  assert.strictEqual(engine.managerUnsackable, false, 'invalid input cannot leave a stale career setting');
  assert.deepStrictEqual(open(null, { kind: 'uxc:' + JSON.stringify({ a: 'newmanager', unsackable: 1 }) }), { ok: true });

  const protectedSave = engine.generateLeague({});
  assert.strictEqual(protectedSave.uxManager.unsackable, true, 'the choice is written into the career state');
  assert.strictEqual(JSON.parse(JSON.stringify(protectedSave)).uxManager.unsackable, true, 'the choice survives save serialization');
  engine.advance(protectedSave);
  assert.strictEqual(protectedSave.sacked, false, 'board dismissal is reversed');
  assert.strictEqual(protectedSave.boardPressure, 5, 'pressure stays below the dismissal threshold');
  assert(!protectedSave.inbox.some((m) => m.title === 'You have been sacked'), 'no false dismissal message is kept');
  engine.startNextSeason(protectedSave);
  assert.strictEqual(protectedSave.sacked, false, 'season rollover cannot dismiss the manager');
  assert(!protectedSave.inbox.some((m) => m.title === 'You have been sacked'));

  const ordinarySave = engine.generateLeague({});
  engine.advance(ordinarySave);
  assert.strictEqual(ordinarySave.sacked, true, 'careers without the option keep normal board behavior');

  const sent = [], listeners = {};
  const page = vm.createContext({
    console,
    window: {
      __lateTexts: { manager: {} },
      hub: { placeBet(arg) { sent.push(arg); return Promise.resolve({ ok: true }); } }
    },
    document: {
      head: { appendChild() {} },
      createElement() { return {}; },
      addEventListener(name, fn) { listeners[name] = fn; },
      getElementById() { return null; }
    },
    C() { return {}; },
    preMode: 'manager',
    preClubHtml() { return '<div class="pick-left">Clubs</div>'; }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'late-manager-ui.js'), 'utf8'), page);
  assert.match(vm.runInContext('preClubHtml()', page), /Unsackable/);
  listeners.change({ target: { closest() { return { checked: true }; } } });
  assert.match(vm.runInContext('preClubHtml()', page), /data-action="lmg-unsackable" checked/);
  listeners.click({ target: { closest(selector) { return selector === '[data-action="pre-start"]' ? {} : null; } } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepStrictEqual(sent.map((arg) => JSON.parse(arg.kind.slice(4))), [
    { a: 'newmanager', unsackable: 1 }, { a: 'newmanager', unsackable: 1 }
  ], 'the selection is sent on change and again before career creation');
}

main().then(() => console.log('late-unsackable: ok')).catch((error) => { console.error(error); process.exitCode = 1; });
