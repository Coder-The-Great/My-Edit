'use strict';

const fs = require('fs');
const path = require('path');
const Module = require('module');
const rules = require('../engine/ux-transfer-windows');
let installed = false, ready = false;

function install(log) {
  if (installed) return;
  installed = true;
  globalThis.__uxTransferWindow = rules.status;
  globalThis.__uxSignedThisWindow = rules.signedThisWindow;
  const compile = Module.prototype._compile;
  let handled = false;
  Module.prototype._compile = function transferWindowCompile(source, filename) {
    if (handled || !/[\\/]engine[\\/]league\.js$/i.test(filename)) return compile.apply(this, arguments);
    handled = true;
    if (Module.prototype._compile === transferWindowCompile) Module.prototype._compile = compile;
    const updated = patch(source, log);
    if (!updated) return compile.apply(this, arguments);
    const result = compile.call(this, updated, filename);
    ready = true;
    log('transfer windows: game engine hook installed');
    return result;
  };
}

function patch(source, log) {
    const transfer = [...source.matchAll(/function transferWindow\(([^,()]+),([^()]+)\)\{/g)];
    const signed = [...source.matchAll(/function signedThisWindow\(([^,()]+),([^()]+)\)\{/g)];
    if (transfer.length !== 1 || signed.length !== 1 || [transfer[0][1], transfer[0][2], signed[0][1], signed[0][2]].some((arg) => !/^[$\w]+$/.test(arg.trim()))) {
      log('transfer windows: incompatible game engine; custom windows disabled');
      return null;
    }
    const inserts = [
      { match: transfer[0], code: (state, date) => 'const __uxWindow=globalThis.__uxTransferWindow(' + state + ',' + date + ');if(__uxWindow!==null){if(__uxWindow.open){const __uxNative=transferWindow(Object.assign({},' + state + ',{uxTransferWindows:null}),' + date + ');if(__uxNative.kind==="off-season"||__uxNative.kind==="pre-season")__uxWindow.kind=__uxNative.kind;}return __uxWindow;}' },
      { match: signed[0], code: (state, player) => 'if(Array.isArray(' + state + '.uxTransferWindows)){const __uxNative=transferWindow(Object.assign({},' + state + ',{uxTransferWindows:null}));return globalThis.__uxSignedThisWindow(' + state + ',' + player + ',__uxNative.kind);}' }
    ].sort((a, b) => b.match.index - a.match.index);
    let updated = source;
    for (const { match, code } of inserts) {
      const end = match.index + match[0].length;
      updated = updated.slice(0, end) + code(match[1].trim(), match[2].trim()) + updated.slice(end);
    }
    return updated;
}

// The game loads its engine before the injector can attach, so load a patched copy and move its functions onto the live exports.
function loadLate(file, live, log) {
  const updated = patch(fs.readFileSync(file, 'utf8'), log);
  if (!updated) return false;
  globalThis.__uxTransferWindow = rules.status;
  globalThis.__uxSignedThisWindow = rules.signedThisWindow;
  const copy = new Module(file, null);
  copy.filename = file;
  copy.paths = Module._nodeModulePaths(path.dirname(file));
  copy._compile(updated, file);
  for (const key of Object.keys(copy.exports)) {
    const d = Object.getOwnPropertyDescriptor(live, key);
    if (d && (d.get || !d.writable)) continue;
    try { live[key] = copy.exports[key]; } catch (e) { /* read-only export */ }
  }
  ready = true;
  log('transfer windows: game engine hook installed late');
  return true;
}

module.exports = { install, loadLate, ready: () => ready };
