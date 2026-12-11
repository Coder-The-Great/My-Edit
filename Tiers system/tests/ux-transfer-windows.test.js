'use strict';
const assert = require('assert');
const path = require('path');
const vm = require('vm');
const fs = require('fs');
const { spawnSync } = require('child_process');
const rules = require('../src/engine/ux-transfer-windows');
const hook = require('../src/injector/transfer-hook');
const APP = path.join(__dirname, '..', '..', 'app_extracted');

{
  const script = `const Module=require('module'), assert=require('assert'), hook=require(${JSON.stringify(path.join(__dirname, '..', 'src', 'injector', 'transfer-hook.js'))});
    let message=''; const original=Module.prototype._compile; hook.install((text)=>{message=text});
    const m=new Module('probe'); m._compile('module.exports={ok:true};',${JSON.stringify(path.join(APP, 'engine', 'league.js'))});
    assert(m.exports.ok && !hook.ready() && /incompatible/.test(message)); assert.strictEqual(Module.prototype._compile,original);`;
  const child = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8' });
  assert.strictEqual(child.status, 0, child.stderr);
}

{
  const script = `const assert=require('assert'), hook=require(${JSON.stringify(path.join(__dirname, '..', 'src', 'injector', 'transfer-hook.js'))});
    const file=${JSON.stringify(path.join(APP, 'engine', 'league.js'))}; const live=require(file); assert(!hook.ready());
    assert(hook.loadLate(file, live, ()=>{}) && hook.ready());
    const state={currentDate:'2027-03-05',uxTransferWindows:[{from:'03-01',to:'03-10'}],events:[],fixtures:[]};
    assert(live.transferWindow(state).open && live.transferWindow(state).windowId === '0:2027');
    assert(!live.transferWindow({...state,currentDate:'2027-06-05'}).open);`;
  const child = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8' });
  assert.strictEqual(child.status, 0, (child.stderr || '').slice(-800));
}

const windows = [{ from: '12-20', to: '01-10' }, { from: '06-01', to: '06-30' }];
assert.deepStrictEqual(rules.validate(windows), []);
assert(rules.validate([{ from: '02-29', to: '03-01' }]).length);
assert(rules.validate(windows.concat({ from: '01-10', to: '01-12' })).length, 'overlapping end dates are rejected');
const calendar = { uxTransferWindows: windows, currentDate: '2027-01-10' };
assert.strictEqual(rules.status(calendar).closesOn, '2027-01-10');
assert.deepStrictEqual(rules.status(calendar, '2027-01-11'), { open: false, kind: 'closed', nextOpens: '2027-06-01' });
assert.strictEqual(rules.status(calendar, '2028-12-20').closesOn, '2029-01-10');
assert.strictEqual(rules.status({ uxTransferWindows: [{ from: '02-28', to: '03-01' }], currentDate: '2028-02-29' }).closesOn, '2028-03-01', 'leap days within a window remain open');
assert.strictEqual(rules.status({ uxTransferWindows: [{ from: '01-01', to: '12-31' }], currentDate: '2028-02-29' }).closesOn, null, 'a full-year window does not close at New Year');
assert.strictEqual(rules.status({ uxTransferWindows: [], currentDate: '2027-01-01' }).nextOpens, null);
assert.strictEqual(rules.status({ currentDate: '2027-01-01' }), null, 'existing careers use the game rules');
assert(rules.signedThisWindow({ ...calendar, currentDate: '2027-01-05' }, { signedDate: '2026-12-25' }, 'off-season'));
assert(!rules.signedThisWindow({ uxTransferWindows: [{ from: '01-01', to: '01-10' }, { from: '02-01', to: '02-10' }], currentDate: '2027-02-05' }, { signedDate: '2027-01-05' }, 'pre-season'), 'separate windows do not share signing restrictions');
{
  const unavailable = { generateLeague: () => ({}), advance: () => 'ok' };
  rules.wrapEngine(unavailable, false);
  assert.throws(() => unavailable.generateLeague({ real: { transferWindows: windows } }), /unavailable/);
  assert.throws(() => unavailable.advance(calendar), /unavailable/);
  assert.strictEqual(unavailable.advance({}), 'ok', 'careers without custom windows still work if the hook is unavailable');
}

hook.install(() => {});
const engine = require(path.join(APP, 'engine', 'league.js'));
assert(hook.ready(), 'the real engine was hooked before loading');
const offSeason = { currentDate: '2027-12-25', uxTransferWindows: windows, events: [{ startDate: '2027-02-01', endDate: '2027-06-01', kind: 'open' }], fixtures: [] };
assert.strictEqual(engine.transferWindow(offSeason).kind, 'off-season', 'custom windows preserve off-season contract rules');
const real = require(path.join(APP, 'data', 'rlcs-2027.json'));
const worldRules = require(path.join(APP, 'engine', 'world.js'));
rules.wrapWorld(worldRules, true);
rules.wrapEngine(engine, true);
const ctx = { base: real, bases: { 2027: real }, reserved: new Set(), nations: new Set(), fixedAbbrevs: {} };
const world = worldRules.blankWorld('Transfer test', 2027);
world.transferWindows = windows;
const checked = worldRules.checkWorld(world, ctx);
assert.deepStrictEqual(checked.errors, []);
assert.deepStrictEqual(JSON.parse(JSON.stringify(checked.world)).transferWindows, windows, 'world export keeps windows');
const data = worldRules.applyWorld(real, JSON.parse(JSON.stringify(checked.world)));
assert.deepStrictEqual(data.transferWindows, windows);
world.transferWindows = [{ from: '01-01', to: '01-15' }, { from: '01-15', to: '02-01' }];
assert(worldRules.checkWorld(world, ctx).errors.some((error) => error.includes('overlaps')));
assert.throws(() => worldRules.applyWorld(real, world), /overlaps/);

let seed = 12;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const config = { teamName: real.regions[0].teams[0].name, real: data, startDate: engine.careerStartFor(2027), calendar: 'rlcs', economy: 'real' };
let career = engine.generateLeague(config, rand);
career.currentDate = '2027-04-15';
const target = career.players.find((p) => p.teamId >= 0 && p.teamId !== career.userTeamId && !p.retired);
assert.strictEqual(engine.makeOffer(career, target.id, 1000000, rand).error, 'The transfer window is closed.', 'internal manager transfer check follows custom dates');
career.currentDate = '2027-06-15';
assert.notStrictEqual(engine.makeOffer(JSON.parse(JSON.stringify(career)), target.id, 1000000, rand).error, 'The transfer window is closed.', 'manager transfers open on configured dates');
career.uxTransferWindows = [{ from: '06-01', to: '06-30' }, { from: '07-01', to: '07-20' }];
target.signedDate = '2027-06-02';
assert.match(engine.makeOffer(career, target.id, 1000000, rand).error, /already moved in this transfer window/);
career.currentDate = '2027-07-05';
assert(engine.makeOffer(career, target.id, 1000000, rand).ok, 'a player signed in a different custom window can receive an offer');
career.uxTransferWindows = windows;
career = JSON.parse(JSON.stringify(career));
assert(engine.transferWindow(career, '2028-12-25').open, 'windows survive save/load and repeat yearly');
const player = engine.generateLeague({ ...config, mode: 'player', playerName: 'Test', playerRating: 70 }, rand);
player.currentDate = '2027-04-15';
assert.strictEqual(engine.careerMoveView(player).window.open, false, 'player-career internal transfer view uses the same dates');
player.currentDate = '2027-06-15';
assert.strictEqual(engine.careerMoveView(player).window.open, true);

{
  const listeners = {}, context = {
    __uxTransferRules: rules, __uxTransferAvailable: true, wTab: 'clubs', wEd: { world: {} },
    worldEdHtml: () => '<div class="pre wed"><div class="wed-tabs"></div><div id="w-status"></div></div>',
    wLeftHtml: () => 'clubs', wRightHtml: () => 'club editor',
    tl: (s) => s, esc: (s) => String(s), render() {}, wSaveSoon() {}, showToast(text) { context.toast = text; },
    document: { addEventListener(type, fn) { listeners[type] = fn; } }
  };
  context.window = context;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'ux-transfer-windows-ui.js'), 'utf8'), context);
  assert(context.worldEdHtml().includes('data-transfer-window="tab"'));
  const click = (action, index) => listeners.click({ target: { closest: () => ({ dataset: { transferWindow: action, index } }) }, preventDefault() {}, stopImmediatePropagation() {} });
  click('tab'); click('toggle'); click('add');
  assert.strictEqual(context.wEd.world.transferWindows.length, 1);
  listeners.change({ target: { dataset: { transferField: 'to', transferPart: 'month', index: '0' }, value: '2' } });
  assert.strictEqual(context.wEd.world.transferWindows[0].to, '02-01');
  click('add');
  assert.strictEqual(context.wEd.world.transferWindows.length, 2);
  click('remove', '1');
  click('toggle');
  assert(!('transferWindows' in context.wEd.world), 'game defaults can be restored');
}
console.log('custom transfer windows ok');
