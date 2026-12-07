// All-region tournament browser. It displays only draws and results retained by the career.
(function () {
  'use strict';
  if (window.__uxTournamentBrowser || typeof C !== 'function' || typeof BIG_LISTS !== 'object' || !BIG_LISTS.season) return;
  window.__uxTournamentBrowser = true;

  const T = (text, vars) => esc(tl(text, vars));
  const state = { season: 0, region: '', event: '' };
  const style = document.createElement('style');
  style.textContent = '.ut-controls{display:flex;gap:12px;flex-wrap:wrap;margin:0 0 16px}.ut-controls label{display:flex;flex-direction:column;gap:5px}.ut-controls select{max-width:min(100%,520px)}.ut-section{margin:18px 0}.ut-rounds{display:flex;align-items:flex-start;gap:14px;overflow:auto;padding-bottom:12px}.ut-round{flex:0 0 235px}.ut-round h4{margin:0 0 8px}.ut-match{border:1px solid var(--border, #555);border-radius:5px;margin:0 0 8px;overflow:hidden}.ut-side{display:flex;gap:8px;justify-content:space-between;padding:7px}.ut-side+.ut-side{border-top:1px solid var(--border, #555)}.ut-side.won{font-weight:bold}.ut-note{opacity:.75;margin:10px 0}';
  document.head.appendChild(style);

  const regions = (c) => (c.regions || []).concat((c.tierB && c.tierB.regions) || []);
  function entries(c) {
    const out = [], keys = new Set(), add = (kind, e, region, extra) => {
      if (!e || e.skipped || e.stage === 'cancelled') return;
      const id = e.id == null ? [e.split, e.index, e.startDate, e.name].join(':') : e.id;
      const key = kind + ':' + (region || '') + ':' + String(id);
      if (keys.has(key)) return;
      keys.add(key);
      out.push({ key, kind, event: e, region: region || '', ...(extra || {}) });
    };
    const home = String(c.userRegion || '').replace(/_b$/, '');
    const shadows = c.regionEvents || {};
    for (const e of c.events || []) {
      if (e.kind !== 'open') { add('base', e, ''); continue; }
      add('base', e, home);
      for (const r of c.regions || []) {
        if (r.id === home) continue;
        const found = (shadows[r.id] || []).find((x) => x.kind === 'open' && x.startDate === e.startDate && x.index === e.index);
        add('base', found || e, r.id, found ? null : { unavailable: true });
      }
    }
    for (const [region, list] of Object.entries(shadows)) for (const e of list || []) add('base', e, region);
    for (const e of (c.uxMajors && c.uxMajors.events) || []) add('extra', e, e.region);
    for (const e of (c.tierB && c.tierB.cups) || []) add('cup', e, e.region);
    for (const e of (c.duels && c.duels.events) || []) add('duel', e, e.regionId);
    for (const e of (c.intl && c.intl.cups) || []) add('international', e, '');
    for (const e of (c.customTournaments && c.customTournaments.events) || []) add('custom', e, '');
    for (const e of (c.uxClub && c.uxClub.inv) || []) add('invite', e, '');
    for (const e of (c.uxClub && c.uxClub.shows) || []) add('show', e, '');
    return out.sort((a, b) => String(a.event.startDate || a.event.start || '').localeCompare(String(b.event.startDate || b.event.start || '')) || a.key.localeCompare(b.key));
  }
  const name = (id) => {
    if (id == null || id < 0) return T('To be decided');
    const t = teamById(id) || pastTeams.find((n) => n.id === id) || (((C().intl || {}).nations || []).find((n) => n.id === id));
    return esc(t ? t.name : tl('Unknown participant'));
  };
  function score(slot, id, fixtures) {
    if (slot.winner == null || id == null) return '';
    if (Number.isFinite(slot.winsW) && Number.isFinite(slot.winsL)) return String(slot.winner === id ? slot.winsW : slot.winsL);
    if (Array.isArray(slot.score) && slot.score.length === 2) return String(id === slot.teamA ? slot.score[0] : slot.score[1]);
    const f = fixtures.find((x) => x.id === slot.fixtureId && x.played);
    if (!f) return '';
    if (f.homeId === id) return String(f.homeWins);
    if (f.awayId === id) return String(f.awayWins);
    return '';
  }
  function match(slot, fixtures) {
    const side = (id) => '<div class="ut-side' + (id != null && id === slot.winner ? ' won' : '') + '"><span>' + name(id) + '</span><b>' + esc(score(slot, id, fixtures)) + '</b></div>';
    return '<div class="ut-match">' + side(slot.teamA) + side(slot.teamB) + '</div>';
  }
  function slotsHtml(slots, fixtures) {
    const byId = new Map(slots.map((s) => [s.id, s])), depths = new Map(), active = new Set();
    const depth = (s) => {
      if (depths.has(s.id)) return depths.get(s.id);
      if (active.has(s.id)) return 0;
      active.add(s.id);
      const parents = [s.a, s.b].map((r) => r && byId.get(r.from)).filter(Boolean);
      const n = parents.length ? 1 + Math.max(...parents.map(depth)) : Number.isInteger(s.md) && s.md > 0 ? s.md - 1 : 0;
      active.delete(s.id); depths.set(s.id, n); return n;
    };
    const rounds = new Map();
    for (const s of slots) { const n = depth(s); if (!rounds.has(n)) rounds.set(n, []); rounds.get(n).push(s); }
    return '<div class="ut-rounds">' + [...rounds.entries()].sort((a, b) => a[0] - b[0]).map(([n, list]) =>
      '<div class="ut-round"><h4>' + T('Round {n}', { n: n + 1 }) + '</h4>' + list.map((s) => match(s, fixtures)).join('') + '</div>').join('') + '</div>';
  }
  function swissHtml(e) {
    if (!(e.sw || []).length) return '';
    return e.sw.map((g) => {
      const log = g.sw && g.sw.log;
      if (!Array.isArray(log)) return '<div class="ut-note">' + T('This group’s match history is no longer available.') + '</div>';
      const rounds = new Map();
      for (const [round, winner, loser] of log) {
        if (!rounds.has(round)) rounds.set(round, []);
        rounds.get(round).push({ teamA: winner, teamB: loser, winner });
      }
      return '<section class="ut-section"><h3>' + T('Group {group}', { group: g.key }) + '</h3><div class="ut-rounds">' +
        [...rounds.entries()].sort((a, b) => a[0] - b[0]).map(([round, matches]) => '<div class="ut-round"><h4>' + T('Round {n}', { n: round + 1 }) + '</h4>' + matches.map((s) => match(s, [])).join('') + '</div>').join('') + '</div></section>';
    }).join('');
  }
  function showHtml(e) {
    const rounds = ((e.result && e.result.rounds) || (e.live && e.live.rounds) || []).slice();
    if (e.live && e.live.cur) {
      const alive = e.live.alive || [];
      rounds.push((e.live.cur.pairs || []).map((p) => {
        const a = (alive.find((x) => x.id === p.a) || {}).name || tl('To be decided');
        const b = (alive.find((x) => x.id === p.b) || {}).name || tl('To be decided');
        return { a, b, sa: p.sa, sb: p.sb, winner: p.sa != null && p.sb != null ? (p.sa > p.sb ? a : b) : null };
      }));
    }
    if (!rounds.length) return '<p class="ut-note">' + T(e.done ? 'This bracket is no longer available.' : 'The draw has not been made yet.') + '</p>';
    return '<div class="ut-rounds">' + rounds.map((matches, i) => '<div class="ut-round"><h4>' + T('Round {n}', { n: i + 1 }) + '</h4>' +
      matches.map((m) => {
        const side = (n, score) => '<div class="ut-side' + (m.winner === n ? ' won' : '') + '"><span>' + esc(n) + '</span><b>' + esc(score == null ? '' : score) + '</b></div>';
        return '<div class="ut-match">' + side(m.a, m.sa) + side(m.b, m.sb) + '</div>';
      }).join('') + '</div>').join('') + '</div>';
  }
  function details(entry, c) {
    const e = entry.event;
    if (entry.unavailable) return '<p class="ut-note">' + T(e.stage === 'done' ? 'This regional bracket is no longer available.' : 'This regional bracket has not been drawn yet.') + '</p>';
    if (entry.kind === 'custom' && typeof calEventById === 'function' && typeof eventPanelHtml === 'function') {
      const stand = calEventById(e.id);
      if (stand && stand.ctEv) return eventPanelHtml(stand);
    }
    if (e.swiss) return swissHtml(e) || '<p class="ut-note">' + T('The draw has not been made yet.') + '</p>';
    if (entry.kind === 'show') return showHtml(e);
    const slots = e.slots || [], groups = e.groups || [], fixtures = c.fixtures || [];
    if (!slots.length) return '<p class="ut-note">' + T(e.stage === 'done' || e.status === 'done' ? 'This bracket is no longer available.' : 'The draw has not been made yet.') + '</p>';
    const used = new Set(), sections = [];
    for (const [i, group] of groups.entries()) {
      const selected = slots.filter((s) => typeof s.id === 'string' && (group.prefix && s.id.startsWith(group.prefix + '-') || group.id && s.group === group.id));
      if (!selected.length) continue;
      selected.forEach((s) => used.add(s));
      const seeds = group.teamIds || group.seeds;
      const drawn = selected.map((s) => ({ ...s,
        teamA: s.teamA != null ? s.teamA : seeds && s.a && Number.isInteger(s.a.seed) ? seeds[s.a.seed] : null,
        teamB: s.teamB != null ? s.teamB : seeds && s.b && Number.isInteger(s.b.seed) ? seeds[s.b.seed] : null }));
      sections.push('<section class="ut-section"><h3>' + T('Group {group}', { group: group.letter || group.id || String.fromCharCode(65 + i) }) + '</h3>' + slotsHtml(drawn, fixtures) + '</section>');
    }
    const rest = slots.filter((s) => !used.has(s));
    if (rest.length) sections.push('<section class="ut-section"><h3>' + T('Bracket') + '</h3>' + slotsHtml(rest, fixtures) + '</section>');
    return sections.join('');
  }
  const records = {};
  let pastTeams = [];
  function loadSeason(n) {
    if (records[n]) return;
    records[n] = 'loading';
    const done = (r) => { records[n] = r; if (state.season === n) render(); };
    window.hub.getSeasonHistory(n).then((r) => done(r && r.ok && r.record ? r.record : null)).catch(() => done(null));
  }
  function browser() {
    const live = C(), seasons = [live.season].concat((live.seasonHistory || []).map((h) => h.season).filter((n) => n < live.season).sort((a, b) => b - a));
    if (!state.season || !seasons.includes(state.season)) state.season = live.season;
    const past = state.season !== live.season;
    if (past) loadSeason(state.season);
    const rec = past ? records[state.season] : null;
    pastTeams = rec && rec !== 'loading' ? rec.teams || [] : [];
    const seasonSel = '<label>' + T('Season') + '<select data-ut="season">' + seasons.map((n) => '<option value="' + n + '"' + (n === state.season ? ' selected' : '') + '>' + esc(tl('Season {n}', { n }) + (n === live.season ? ' · ' + tl('Current') : '')) + '</option>').join('') + '</select></label>';
    let c = live;
    if (past) {
      if (!rec || rec === 'loading') return '<div class="ut-controls">' + seasonSel + '</div><p class="ut-note">' + T(rec === 'loading' ? 'Loading…' : 'This season’s record is no longer available.') + '</p>';
      const hist = live.seasonHistory || [], mine = hist.find((h) => h.season === state.season), prev = hist.filter((h) => h.season < state.season).sort((a, b) => b.season - a.season)[0];
      const dateKey = (value) => String(value || '').replace(/^(\d{4}):(\d{2})-\s*(\d{2})$/, '$1-$2-$3');
      const inSeason = (e) => {
        if (e.season != null) return e.season === state.season;
        const d = dateKey(e.startDate || e.start || e.endDate);
        return !!mine && !!d && d <= dateKey(mine.endDate) && (!prev || d > dateKey(prev.endDate));
      };
      const pick = (list) => (list || []).filter(inSeason);
      c = { ...live, events: rec.events || [], regionEvents: rec.regionEvents || {}, fixtures: (rec.fixtures || []).concat(live.fixtures || []),
        uxMajors: live.uxMajors && { events: pick(live.uxMajors.events) },
        tierB: live.tierB && { regions: live.tierB.regions, cups: [] },
        duels: live.duels && { events: pick(live.duels.events) },
        intl: live.intl && { ...live.intl, cups: pick(live.intl.cups) },
        customTournaments: live.customTournaments && { events: pick(live.customTournaments.events) },
        uxClub: live.uxClub && { inv: pick(live.uxClub.inv), shows: pick(live.uxClub.shows) } };
    }
    const all = entries(c), regs = regions(c), list = all.filter((x) => !state.region || !x.region || x.region === state.region);
    const chosen = list.find((x) => x.key === state.event) || list[0];
    const regionName = (id) => ((regs.find((r) => r.id === id) || {}).name || id);
    const options = (values, selected) => values.map(([v, n]) => '<option value="' + esc(v) + '"' + (v === selected ? ' selected' : '') + '>' + esc(n) + '</option>').join('');
    const controls = '<div class="ut-controls">' + seasonSel + '<label>' + T('Region') + '<select data-ut="region">' + options([['', tl('All regions')]].concat(regs.map((r) => [r.id, r.name || r.id])), state.region) + '</select></label>' +
      '<label>' + T('Tournament') + '<select data-ut="event">' + options(list.map((x) => [x.key, (x.event.startDate || x.event.start || '') + ' · ' + x.event.name + (x.region ? ' · ' + regionName(x.region) : '')]), chosen ? chosen.key : '') + '</select></label></div>';
    return controls + (chosen ? '<h2>' + esc(chosen.event.name) + (chosen.region ? ' · ' + esc(regionName(chosen.region)) : '') + '</h2>' + details(chosen, c) : '<p class="ut-note">' + T('No tournaments are available.') + '</p>');
  }
  const season = BIG_LISTS.season, tabs = season.tabs, renderSeason = season.render;
  season.tabs = function () { return tabs.apply(this, arguments).concat([['utournaments', 'Tournaments']]); };
  season.render = function () { return leagueView === 'utournaments' ? browser() : renderSeason.apply(this, arguments); };
  if (typeof leagueBodyHtml === 'function') {
    const original = leagueBodyHtml;
    leagueBodyHtml = function () { return leagueView === 'utournaments' ? browser() : original.apply(this, arguments); }; // eslint-disable-line no-global-assign
  }
  document.addEventListener('change', (event) => {
    const el = event.target;
    if (!el || !el.dataset || !el.dataset.ut) return;
    if (el.dataset.ut === 'season') { state.season = Number(el.value); state.event = ''; }
    else if (el.dataset.ut === 'region') { state.region = el.value; state.event = ''; }
    else if (el.dataset.ut === 'event') state.event = el.value;
    else return;
    event.stopImmediatePropagation();
    render();
  }, true);
})();
