'use strict';

const DAY = 86400000;
const dateNumber = (date) => Date.parse(date + 'T12:00:00Z');
const addDays = (date, days) => new Date(dateNumber(date) + days * DAY).toISOString().slice(0, 10);
const validMonthDay = (value) => {
  if (typeof value !== 'string' || !/^\d\d-\d\d$/.test(value)) return false;
  const date = '2001-' + value, parsed = new Date(dateNumber(date));
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
};

function validate(windows) {
  if (!Array.isArray(windows)) return ['Transfer windows must be a list.'];
  const errors = [], occupied = new Set();
  windows.forEach((window, index) => {
    if (!window || !validMonthDay(window.from) || !validMonthDay(window.to)) {
      errors.push('Transfer window ' + (index + 1) + ' needs valid annual start and end dates (February 29 is not supported).');
      return;
    }
    let date = '2001-' + window.from;
    for (let i = 0; i < 365; i++) {
      const monthDay = date.slice(5);
      if (occupied.has(monthDay)) {
        errors.push('Transfer window ' + (index + 1) + ' overlaps another window.');
        return;
      }
      occupied.add(monthDay);
      if (monthDay === window.to) return;
      date = addDays(date, 1);
    }
  });
  return errors;
}

function status(state, date) {
  if (!state || !Array.isArray(state.uxTransferWindows)) return null;
  const windows = state.uxTransferWindows, today = date || state.currentDate;
  const pick = (d) => {
    const md = d.slice(5);
    return windows.findIndex((w) => w.from <= w.to ? md >= w.from && md <= w.to : md >= w.from || md <= w.to);
  };
  const index = pick(today);
  if (index >= 0) {
    const start = windows[index].from;
    const year = Number(today.slice(0, 4)) - (start > windows[index].to && today.slice(5) <= windows[index].to ? 1 : 0);
    const allYear = start !== '03-01' && addDays('2001-' + start, -1).slice(5) === windows[index].to;
    const windowId = index + ':' + (allYear ? 'always' : year);
    const endYear = year + (start > windows[index].to ? 1 : 0);
    return { open: true, kind: 'custom-' + index, closesOn: allYear ? null : endYear + '-' + windows[index].to, windowId };
  }
  const year = Number(today.slice(0, 4));
  const starts = windows.map((window) => (today.slice(5) < window.from ? year : year + 1) + '-' + window.from).sort();
  return { open: false, kind: 'closed', nextOpens: starts[0] || null };
}

function signedThisWindow(state, player, nativeKind) {
  if (!state || !Array.isArray(state.uxTransferWindows)) return null;
  if (!player || !player.signedDate) return false;
  const now = status(state), signed = status(state, player.signedDate);
  if (!now.open || !signed.open || now.windowId !== signed.windowId) return false;
  const days = (dateNumber(state.currentDate) - dateNumber(player.signedDate)) / DAY;
  return days >= 0 && days < (nativeKind === 'off-season' || nativeKind === 'pre-season' ? 200 : 120);
}

function wrapWorld(rules, enabled) {
  const check = rules.checkWorld, apply = rules.applyWorld;
  rules.checkWorld = function checkTransferWindows(world) {
    const out = check.apply(this, arguments);
    if (!world || !Object.prototype.hasOwnProperty.call(world, 'transferWindows')) return out;
    const errors = validate(world.transferWindows);
    if (!enabled) errors.push('Custom transfer windows are unavailable. Restart the Modifier and pause briefly at the beta screen before continuing.');
    out.world.transferWindows = world.transferWindows;
    out.errors = out.errors.concat(errors);
    return out;
  };
  rules.applyWorld = function applyTransferWindows(real, world) {
    if (world && Object.prototype.hasOwnProperty.call(world, 'transferWindows')) {
      const errors = validate(world.transferWindows);
      if (!enabled || errors.length) throw new Error(errors.join(' ') || 'Custom transfer windows are unavailable. Restart the Modifier.');
    }
    const out = apply.apply(this, arguments);
    if (world && Object.prototype.hasOwnProperty.call(world, 'transferWindows')) out.transferWindows = world.transferWindows.map((window) => ({ ...window }));
    return out;
  };
}

function wrapEngine(engine, enabled) {
  const generate = engine.generateLeague;
  engine.generateLeague = function generateWithTransferWindows(config) {
    if (config && config.real && Object.prototype.hasOwnProperty.call(config.real, 'transferWindows')) {
      const errors = validate(config.real.transferWindows);
      if (!enabled || errors.length) throw new Error(errors.join(' ') || 'Custom transfer windows are unavailable. Restart the Modifier.');
    }
    const state = generate.apply(this, arguments);
    if (config && config.real && Object.prototype.hasOwnProperty.call(config.real, 'transferWindows')) {
      state.uxTransferWindows = config.real.transferWindows.map((window) => ({ ...window }));
    }
    return state;
  };
  if (!enabled) for (const name of ['advance', 'transferWindow', 'transferWindows', 'makeOffer', 'respondOfferIn', 'counterOfferIn', 'proposeContract', 'attemptContract', 'careerMoveView', 'answerCareerOffer']) {
    const original = engine[name];
    if (typeof original !== 'function') continue;
    engine[name] = function unavailableTransferWindows(state) {
      if (state && Array.isArray(state.uxTransferWindows)) throw new Error('Custom transfer windows are unavailable. Restart the Modifier.');
      return original.apply(this, arguments);
    };
  }
}

module.exports = { validate, status, signedThisWindow, wrapWorld, wrapEngine };
