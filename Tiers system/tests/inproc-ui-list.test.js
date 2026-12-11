'use strict';
// The injector maps the UI file list to variables by position: a file added to UI without a matching variable shifts every later file (and drops the last).
const assert = require('assert');
const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'injector', 'inproc.js'), 'utf8');
const files = src.match(/const UI = \[([^\]]*)\]/)[1].split(',').map((s) => s.trim()).filter(Boolean);
const names = src.match(/const \[([^\]]*)\] = UI\.map/)[1].split(',').map((s) => s.trim());
assert.strictEqual(names.length, files.length, 'UI list has ' + files.length + ' files but ' + names.length + ' variables');
const concat = src.split('\n').find((l) => /const ui = 'window\.__uxPrize/.test(l));
const run = src.split('\n').find((l) => /const run = snapshot/.test(l));
for (const n of names) if (!/^(acadSrc|personaSrc|betRulesSrc)$/.test(n)) {
  assert(concat.includes("' + " + n + " + '") || concat.includes(n + " + ';'") || run.includes("' + " + n + " + '"), 'variable ' + n + ' is never injected');
}
// every page script parses once guarded, and one that throws does not stop the ones after it
const fs = require('fs'), path = require('path'), vm = require('vm');
const { guard, UI } = require('../src/injector/inproc');
for (const f of UI) assert.doesNotThrow(() => new vm.Script(guard(path.basename(f), fs.readFileSync(f, 'utf8'))), path.basename(f) + ' does not parse');
const tournament = path.join(__dirname, '..', 'src', 'ui', 'ux-tournaments-ui.js');
assert(src.includes("guard('ux-tournaments-ui.js'") && src.includes("+ tournamentUi +"), 'tournament browser is injected');
assert.doesNotThrow(() => new vm.Script(guard(path.basename(tournament), fs.readFileSync(tournament, 'utf8'))));
const renewals = path.join(__dirname, '..', 'src', 'ui', 'ux-contract-renewals-ui.js');
assert(src.includes("guard('ux-contract-renewals-ui.js'") && src.includes("+ contractRenewalsUi +"), 'contract renewal UI is injected');
assert.doesNotThrow(() => new vm.Script(guard(path.basename(renewals), fs.readFileSync(renewals, 'utf8'))));
const page = { window: {}, console: { error() {} } };
vm.runInNewContext(guard('broken.js', 'window.gone.x = 1;') + ';' + guard('next.js', 'window.next = 1; // a comment on the last line'), page);
assert.strictEqual(page.window.next, 1, 'the next script still runs');
assert(page.window.__modErrors.length === 1 && /^broken\.js: /.test(page.window.__modErrors[0]), 'the failure is named');
console.log('inproc ui list ok (' + files.length + ' files)');
