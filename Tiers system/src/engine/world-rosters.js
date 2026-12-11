'use strict';

function install(engine) {
  const generate = engine.generateLeague;
  const advance = engine.advance;
  if (typeof generate !== 'function' || typeof advance !== 'function' || typeof engine.makeCustomPlayer !== 'function') throw new Error('World roster support requires career generation, advancement and player creation.');

  function fill(state) {
    if (!state || !Array.isArray(state.worldRosterAutoFill)) return;
    const teams = new Map(state.teams.map((t) => [t.id, t]));
    const players = new Map(state.players.map((p) => [p.id, p]));
    const names = new Set(state.players.map((p) => p.name));
    let nextId = state.players.reduce((n, p) => Math.max(n, p.id), -1) + 1;
    for (const id of state.worldRosterAutoFill) {
      const t = teams.get(id);
      if (!t) continue;
      const active = () => t.playerIds.filter((pid) => { const p = players.get(pid); return p && p.teamId === id && !p.retired; });
      if (Array.isArray(t.lineup)) t.lineup = t.lineup.filter((pid) => active().includes(pid));
      while (active().length < 3) {
        const free = state.players.filter((p) => p.teamId === -1 && !p.retired && !p.absence && !p.isUser)
          .sort((a, b) => Number(b.home === t.region) - Number(a.home === t.region) || b.rating - a.rating || a.id - b.id)[0];
        let p = free;
        if (!p) {
          let name = 'Free Agent ' + nextId;
          while (names.has(name)) name = 'Free Agent ' + (++nextId);
          p = engine.makeCustomPlayer({ name, age: 20, rating: 55 }, { id: nextId++, teamId: -1, used: names });
          delete p.custom;
          p.home = t.region;
          state.players.push(p); players.set(p.id, p); names.add(name);
        }
        p.teamId = id;
        p.freeAgent = false;
        p.contractSeasons = 1;
        p.wantsOut = false;
        p.refusing = false;
        t.playerIds.push(p.id);
        if (Array.isArray(t.lineup) && t.lineup.length < 3) t.lineup.push(p.id);
      }
      if (Array.isArray(t.lineup)) for (const pid of active()) if (t.lineup.length < 3 && !t.lineup.includes(pid)) t.lineup.push(pid);
    }
  }

  engine.generateLeague = function generateLeagueWithWorldRosters(config) {
    const state = generate.apply(this, arguments), real = config && config.real;
    if (!real || (!(real.worldRosterEdits || []).length && !(real.worldRemovedNames || []).length)) return state;
    const deleted = new Set(real.worldRemovedNames || []);
    const deletedIds = new Set(state.players.filter((p) => p.teamId === -1 && !p.isUser && deleted.has(p.name)).map((p) => p.id));
    if (deletedIds.size) {
      state.players = state.players.filter((p) => !deletedIds.has(p.id));
      for (const t of state.teams) {
        t.playerIds = t.playerIds.filter((id) => !deletedIds.has(id));
        if (Array.isArray(t.lineup)) t.lineup = t.lineup.filter((id) => !deletedIds.has(id));
      }
    }
    const edited = new Set(real.worldRosterEdits || []);
    const source = (real.regions || []).flatMap((r) => r.teams || [])
      .concat(((real.tierBWorld && real.tierBWorld.regions) || []).flatMap((r) => r.teams || []));
    const byName = new Map(source.map((t) => [t.name, t]));
    const players = new Map(state.players.map((p) => [p.id, p]));
    state.worldRosterAutoFill = [];
    for (const t of state.teams) {
      if (!edited.has(t.name) || !byName.has(t.name)) continue;
      state.worldRosterAutoFill.push(t.id);
      const expected = new Set((byName.get(t.name).players || []).map((p) => p.name));
      for (const id of t.playerIds.slice()) {
        const p = players.get(id);
        if (!p || p.isUser || expected.has(p.name)) continue;
        t.playerIds = t.playerIds.filter((pid) => pid !== id);
        if (Array.isArray(t.lineup)) t.lineup = t.lineup.filter((pid) => pid !== id);
        p.teamId = -1; p.freeAgent = true; p.contractSeasons = 0;
      }
      while (t.playerIds.length > 5) {
        const id = t.playerIds.slice().reverse().find((pid) => !players.get(pid).isUser);
        if (id == null) break;
        const p = players.get(id);
        t.playerIds = t.playerIds.filter((pid) => pid !== id);
        if (Array.isArray(t.lineup)) t.lineup = t.lineup.filter((pid) => pid !== id);
        p.teamId = -1; p.freeAgent = true; p.contractSeasons = 0;
      }
    }
    fill(state);
    return state;
  };
  engine.advance = function advanceWithWorldRosters(state, rand, mode) {
    if (state && Array.isArray(state.worldRosterAutoFill) && state.worldRosterAutoFill.length && mode === 'next') {
      let result = { stopped: 'day' };
      for (let i = 0; i < 200 && result.stopped === 'day'; i++) {
        fill(state);
        result = advance.call(this, state, rand, 'day');
      }
      fill(state);
      return result;
    }
    fill(state);
    const result = advance.apply(this, arguments);
    fill(state);
    return result;
  };
  for (const name of ['simulateFixture', 'simulateNextGame', 'nextUserSeries']) {
    const original = engine[name];
    if (typeof original !== 'function') continue;
    engine[name] = function withWorldRosters(state) {
      fill(state);
      return original.apply(this, arguments);
    };
  }
}

module.exports = { install };
