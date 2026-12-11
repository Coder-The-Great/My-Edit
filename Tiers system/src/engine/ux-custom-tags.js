'use strict';

const PREFIX = 'uxtag:';
const KINDS = new Set(['any', 'worlds', 'major', 'open', 'custom']);

function install(engine, opts = {}) {
  const titles = opts.titles;
  const log = opts.log || (() => {});
  if (!engine) return null;
  if (engine.uxCustomTags) return engine.uxCustomTags;
  if (!titles || !titles.TIER || !titles.KINDS || typeof titles.choices !== 'function') throw new Error('game title API is unavailable');
  if (typeof engine.placeBet !== 'function') throw new Error('game placeBet API is unavailable');

  titles.TIER.custom = 0.5;
  titles.KINDS.custom = { id: (name) => 'custom:' + name, text: '{host}' };

  const stateOf = (s) => {
    const state = s.uxCustomTags || (s.uxCustomTags = { v: 1, nextId: 1, rules: [], done: {} });
    if (!Array.isArray(state.rules)) state.rules = [];
    if (!state.done || typeof state.done !== 'object' || Array.isArray(state.done)) state.done = {};
    if (!Number.isInteger(state.nextId) || state.nextId < 1) state.nextId = 1;
    return state;
  };
  const isPlayerCareer = (s) => !!s && s.mode === 'player' && s.userPlayerId != null;
  const user = (s) => isPlayerCareer(s) && engine.playerById(s, s.userPlayerId);
  const eventKey = (source, e) => [
    source,
    e.id == null ? e.cupId == null ? e.defId == null ? e.name || '' : e.defId : e.cupId : e.id,
    e.regionId || e.region || '',
    e.endDate || e.date || ''
  ].join(':');

  function completedEvents(s) {
    const out = [];
    const add = (source, e, historic) => {
      if (!e || e.skipped || !(historic || e.stage === 'done' || e.status === 'done') || !Array.isArray(e.standings)) return;
      out.push({ source, event: e, key: eventKey(source, e) });
    };
    for (const e of s.events || []) add('official', e);
    for (const [region, list] of Object.entries(s.regionEvents || {})) for (const e of list || []) add('region:' + region, e);
    for (const e of (s.uxMajors || {}).events || []) add('major-series', e);
    for (const e of (s.duels || {}).events || []) add('duel', e);
    for (const e of (s.tierB || {}).history || []) add('tier-b', e, true);
    for (const e of (s.customTournaments || {}).events || []) add('custom', e);
    return out;
  }

  const ruleEventMatches = (rule, row) => rule.kind === 'any' ||
    (rule.kind === 'worlds' && row.event.kind === 'worlds') ||
    (rule.kind === 'major' && row.event.kind === 'major') ||
    (rule.kind === 'open' && row.event.kind === 'open') ||
    (rule.kind === 'custom' && row.source === 'custom');

  function scan(s) {
    if (!isPlayerCareer(s)) return 0;
    const state = stateOf(s), rows = completedEvents(s);
    let count = 0;
    for (const rule of state.rules) {
      for (const row of rows) {
        const key = rule.id + ':' + row.key;
        if (state.done[key]) continue;
        state.done[key] = true;
        if (!ruleEventMatches(rule, row)) continue;
        for (const standing of row.event.standings) {
          if (!standing || !Number.isInteger(standing.placement) || standing.placement > rule.place || standing.placement < 1) continue;
          const team = engine.teamById(s, standing.teamId);
          if (!team) continue;
          for (const id of new Set(team.playerIds || [])) {
            const p = engine.playerById(s, id);
            if (!p || p.retired) continue;
            if (!Array.isArray(p.titles)) p.titles = [];
            if (!p.titles.some((t) => t.k === 'custom' && t.y === 0 && t.h === rule.name)) {
              p.titles.push({ k: 'custom', y: 0, h: rule.name });
              count++;
            }
          }
        }
      }
    }
    return count;
  }

  const safeScan = (s) => {
    try { return scan(s); }
    catch (e) { log('custom tags: scan failed: ' + e.stack); return 0; }
  };

  function snapshot(s, player) {
    const state = stateOf(s);
    return {
      ok: true,
      rules: state.rules.map(({ id, name, kind, place }) => ({ id, name, kind, place })),
      choices: titles.choices(player).map(({ key, display }) => ({ key, display })),
      equipped: s.locker && s.locker.title || ''
    };
  }

  function action(s, request) {
    if (!isPlayerCareer(s)) return { ok: false, error: 'Custom tags are only available in Player Career.' };
    const player = user(s);
    if (!player) return { ok: false, error: 'Your player could not be found.' };
    const state = stateOf(s);
    if (request.a === 'get') return snapshot(s, player);
    if (request.a === 'create') {
      const name = typeof request.name === 'string' ? request.name.trim() : '';
      const kind = request.kind;
      const place = Number(request.place);
      if (!name || name.length > 24 || /[\u0000-\u001f<>]/.test(name)) return { ok: false, error: 'Enter a tag name of 1-24 characters.' };
      if (!KINDS.has(kind)) return { ok: false, error: 'Choose a valid tournament type.' };
      if (!Number.isInteger(place) || place < 1 || place > 16) return { ok: false, error: 'Placement must be from 1st to 16th.' };
      if (state.rules.some((r) => r && typeof r.name === 'string' && r.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: 'You already have a rule with that tag name.' };
      const rule = { id: 'tag-' + state.nextId++, name, kind, place };
      state.rules.push(rule);
      for (const row of completedEvents(s)) state.done[rule.id + ':' + row.key] = true;
      return snapshot(s, player);
    }
    if (request.a === 'equip') {
      const key = typeof request.key === 'string' ? request.key : '';
      if (key && !titles.choices(player).some((choice) => choice.key === key)) return { ok: false, error: 'You have not earned that tag.' };
      if (!s.locker || typeof s.locker !== 'object') s.locker = {};
      if (key) s.locker.title = key;
      else delete s.locker.title;
      return snapshot(s, player);
    }
    return { ok: false, error: 'Unknown custom tag action.' };
  }

  const originalPlaceBet = engine.placeBet;
  if (typeof originalPlaceBet === 'function') {
    engine.placeBet = function customTagAction(s, kind) {
      if (typeof kind !== 'string' || !kind.startsWith(PREFIX)) return originalPlaceBet.apply(this, arguments);
      let request;
      try { request = JSON.parse(kind.slice(PREFIX.length)); }
      catch (e) { return { ok: false, error: 'Invalid custom tag request.' }; }
      if (!request || typeof request !== 'object' || Array.isArray(request)) return { ok: false, error: 'Invalid custom tag request.' };
      try { return action(s, request); }
      catch (e) { log('custom tags: action failed: ' + e.stack); return { ok: false, error: 'Could not update custom tags.' }; }
    };
  }

  for (const name of ['advance', 'startNextSeason']) {
    const original = engine[name];
    if (typeof original !== 'function') continue;
    engine[name] = function advanceWithCustomTags(s) {
      if (name === 'startNextSeason') safeScan(s);
      const result = original.apply(this, arguments);
      safeScan(s);
      return result;
    };
  }

  engine.uxCustomTags = { scan: safeScan, completedEvents };
  log('custom tags installed');
  return engine.uxCustomTags;
}

module.exports = { install };
