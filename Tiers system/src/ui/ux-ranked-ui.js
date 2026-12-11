'use strict';
(function () {
  if (window.__rankedUI || typeof notificationsCardHtml !== 'function' || typeof showModal !== 'function') return;
  window.__rankedUI = true;
  const R = window.__rankedRules;
  const h = (s) => esc(String(s));
  let format = '1v1', selected = null, message = '', busy = false, view = 'queue', draftId = null, draft = null;
  const players = () => {
    const c = C(), club = (c.teams || []).find((t) => t.id === c.userTeamId);
    return (c.players || []).filter((p) => !p.retired && (c.mode === 'player' ? p.id === c.userPlayerId : club && (club.playerIds || []).includes(p.id)));
  };
  function draw() {
    const c = C(), list = players();
    if (!list.some((p) => p.id === selected)) selected = list.length ? list[0].id : null;
    const player = list.find((p) => p.id === selected);
    const fitness = player && player.uxFitness;
    const restDays = fitness ? Math.max(0, Math.floor((Date.parse(c.currentDate + 'T12:00:00Z') - Date.parse(fitness.date + 'T12:00:00Z')) / 86400000) - 1) : 0;
    const fatigue = fitness ? Math.max(0, fitness.fatigue - restDays * 25) : 0;
    const mmr = selected == null ? null : R.rating(c, selected, format);
    const data = c.uxRanked || {}, pending = data.pending, fx = data.fixture;
    if (!draft || draftId !== selected) {
      const saved = (data.auto || {})[selected] || {};
      draft = { games: String(saved.games || 0), formats: (saved.formats || []).slice(), maxFatigue: saved.maxFatigue == null ? '' : String(saved.maxFatigue) };
      draftId = selected;
    }
    const match = (data.history || []).slice(-1)[0];
    const side = (s) => s.map((p) => h(p.name) + ' (' + p.before + ' → ' + p.after + ' · ' + h(tl(R.rank(p.after, match.format))) + ')').join(', ');
    const result = match ? '<p><b>' + h(tl(match.won ? 'Won' : 'Lost')) + ' · ' + h(match.format) + (match.score ? ' · ' + match.score.join('–') : '') + '</b><br>' + side(match.sides[0]) + '<br>' + h(tl('vs')) + ' ' + side(match.sides[1]) + '</p>' : '';
    const board = R.leaderboard(c, format);
    const ranking = '<table class="tbl"><thead><tr><th>#</th><th>' + h(tl('Player')) + '</th><th>' + h(tl('Rank')) + '</th><th>MMR</th></tr></thead><tbody>' + board.map((p, i) => '<tr><td>' + (i + 1) + '</td><td>' + h(p.name) + '</td><td>' + h(tl(R.rank(p.mmr, format))) + '</td><td>' + p.mmr + '</td></tr>').join('') + '</tbody></table>';
    const warnings = Object.entries(data.auto || {}).filter(([, x]) => x.error).map(([id, x]) => {
      const p = (c.players || []).find((v) => v.id === Number(id));
      return '<p role="status">' + h((p ? p.name : id) + ': ' + tl(x.error)) + '</p>';
    }).join('') + (data.worldErrors || []).map((error) => '<p role="status">' + h(tl(error)) + '</p>').join('');
    const automatic = '<hr><h3>' + h(tl('Auto-queue while simulating')) + '</h3><p>' + h(tl('Games per player per day, shared across the selected playlists. Set to 0 to turn off. When multiple playlists are selected, 3v3 is played 60% less often than each other playlist.')) + '</p>' +
      '<p>' + h(tl('Ranked MMR resets every January, April, July and October. A small bonus per match offsets reset losses; displayed MMR is rounded.')) + (data.lastReset ? ' ' + h(tl('Last reset')) + ': ' + h(data.lastReset) + '.' : '') + '</p>' +
      '<p>' + h(tl('Other players take ranked rest days when tired. Matches improve players gradually but increase fatigue; match-free days restore fitness.')) + '</p>' +
      '<label for="ranked-games">' + h(tl('Games per day')) + '</label> <input id="ranked-games" type="number" min="0" max="' + R.MAX_DAILY + '" step="1" value="' + h(draft.games) + '">' +
      '<br><label for="ranked-fatigue">' + h(tl('Keep fatigue at or below (blank = no limit)')) + '</label> <input id="ranked-fatigue" type="number" min="0" max="100" step="1" value="' + h(draft.maxFatigue) + '">' +
      '<div class="btnrow">' + R.FORMATS.map((f) => '<button type="button" class="btn ' + (draft.formats.includes(f) ? 'primary' : 'ghost') + '" data-ranked="auto-format" data-format="' + f + '" aria-pressed="' + draft.formats.includes(f) + '">' + f + '</button>').join('') + '</div>' +
      '<button type="button" class="btn ghost" data-ranked="auto"' + (busy || selected == null ? ' disabled' : '') + '>' + h(tl('Save auto-queue')) + '</button>' + (c.mode !== 'player' ? ' <button type="button" class="btn ghost" data-ranked="auto-squad"' + (busy || selected == null ? ' disabled' : '') + '>' + h(tl('Save for whole squad')) + '</button>' : '') + warnings;
    const controls = '<p>' + (mmr == null ? h(tl('No active player available.')) : h(tl(R.rank(mmr, format))) + ' · ' + mmr + ' MMR · ' + h(tl('Fatigue')) + ': ' + Math.round(fatigue) + '/100') + '</p>' +
      (pending && fx ? '<p><b>' + h(tl('Ready to play')) + ' · ' + h(pending.format) + '</b><br>' + pending.sides.map((ids) => ids.map((id) => { const p = (c.players || []).find((x) => x.id === id); return h(p ? p.name : '?'); }).join(', ')).join('<br>' + h(tl('vs')) + ' ') + '</p>' +
        '<div class="btnrow"><button type="button" class="btn primary" data-action="launch-match" data-id="' + fx.id + '">' + h(tl('Play match')) + '</button><button type="button" class="btn ghost" data-ranked="cancel"' + (busy ? ' disabled' : '') + '>' + h(tl('Cancel queue')) + '</button></div>' :
        '<div class="btnrow"><button type="button" class="btn primary" data-ranked="prepare"' + (busy || selected == null ? ' disabled' : '') + '>' + h(tl('Queue to play')) + '</button><button type="button" class="btn ghost" data-ranked="queue"' + (busy || selected == null ? ' disabled' : '') + '>' + h(tl('Simulate match')) + '</button></div>') +
      automatic + result;
    showModal('<div class="modal"><div class="modal-h">' + h(tl('Ranked queues')) + '</div><div class="modal-b" style="max-height:75vh;overflow:auto">' +
      '<p>' + h(tl('Automatically matched players from your region. Play in Rocket League against bots or simulate. Each playlist has its own MMR.')) + '</p>' +
      '<div class="btnrow"><button type="button" class="btn ' + (view === 'queue' ? 'primary' : 'ghost') + '" data-ranked="view" data-view="queue">' + h(tl('Queue')) + '</button><button type="button" class="btn ' + (view === 'board' ? 'primary' : 'ghost') + '" data-ranked="view" data-view="board">' + h(tl('Top 100')) + '</button></div>' +
      (view === 'queue' && c.mode !== 'player' ? '<label>' + h(tl('Player')) + ' <select id="ranked-player">' + list.map((p) => '<option value="' + p.id + '"' + (p.id === selected ? ' selected' : '') + '>' + h(p.name) + '</option>').join('') + '</select></label>' : '') +
      '<div class="btnrow">' + R.FORMATS.map((f) => '<button type="button" class="btn ' + (format === f ? 'primary' : 'ghost') + '" data-ranked="format" data-format="' + f + '">' + f + '</button>').join('') + '</div>' +
      (view === 'board' ? '<h3>' + h(tl('Global Top 100')) + ' · ' + format + '</h3>' + ranking : controls) +
      '<p role="status">' + h(message) + '</p>' +
      '<div class="btnrow"><button type="button" class="btn ghost" data-action="close-modal">' + h(tl('Close')) + '</button></div></div></div>');
  }
  const card = notificationsCardHtml;
  notificationsCardHtml = function () { // eslint-disable-line no-global-assign
    const html = card.apply(this, arguments);
    return html.replace(/<\/div>\s*$/, '<button type="button" class="btn ghost sm" data-ranked="open">' + h(tl('Ranked queues')) + '</button></div>');
  };
  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'ranked-player') { selected = Number(e.target.value); message = ''; draw(); }
  });
  document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'ranked-games' && draft) draft.games = e.target.value;
    if (e.target && e.target.id === 'ranked-fatigue' && draft) draft.maxFatigue = e.target.value;
  });
  document.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('[data-ranked]');
    if (!b) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (b.dataset.ranked === 'open') {
      message = ''; view = 'queue'; draft = null; busy = true; draw();
      try {
        const r = await window.hub.placeBet({ kind: 'uxrank:' + JSON.stringify({ a: 'sync' }), ref: 0, teamId: 0, stake: 0 });
        if (r && r.ok && r.career) { S = r; render(); } // eslint-disable-line no-global-assign
        else message = (r && r.error) || tl('Could not update ranked resets.');
      } catch (err) {
        console.error(err);
        message = tl('Could not update ranked resets.');
      } finally { busy = false; draw(); }
      return;
    }
    if (b.dataset.ranked === 'view') { view = b.dataset.view; message = ''; draw(); return; }
    if (b.dataset.ranked === 'format') { format = b.dataset.format; message = ''; draw(); return; }
    if (b.dataset.ranked === 'auto-format') {
      const f = b.dataset.format, index = draft.formats.indexOf(f);
      if (index >= 0) draft.formats.splice(index, 1); else draft.formats.push(f);
      draw(); return;
    }
    if (!['queue', 'prepare', 'cancel', 'auto', 'auto-squad'].includes(b.dataset.ranked) || busy) return;
    busy = true; message = ''; draw();
    try {
      const r = await window.hub.placeBet({ kind: 'uxrank:' + JSON.stringify({ a: b.dataset.ranked, format, playerId: selected, games: draft.games === '' ? -1 : Number(draft.games), formats: draft.formats, maxFatigue: draft.maxFatigue === '' ? null : Number(draft.maxFatigue) }), ref: 0, teamId: 0, stake: 0 });
      if (r && r.ok && r.career) { S = r; if (b.dataset.ranked === 'auto' || b.dataset.ranked === 'auto-squad') message = tl('Auto-queue saved.'); render(); } // eslint-disable-line no-global-assign
      else message = (r && r.error) || tl('The ranked match could not be played.');
    } catch (err) {
      console.error(err);
      message = tl('The ranked match could not be played.');
    } finally { busy = false; draw(); }
  }, true);
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-action="play-basic-bots"]');
    if (!b) return;
    const c = S && S.career, fx = c && c.uxRanked && c.uxRanked.fixture;
    if (!fx || Number(b.dataset.id) !== fx.id) return;
    e.preventDefault(); e.stopImmediatePropagation();
    closeModal();
    if (typeof showToast === 'function') showToast(tl('Ranked matches require community bots. Install them in Setup.'), 'error');
  }, true);
  const renderPage = window.render;
  if (typeof renderPage === 'function') window.render = function () {
    const c = S && S.career, fx = c && c.uxRanked && c.uxRanked.fixture;
    if (!fx || c.pendingMatch !== fx.id || !Array.isArray(c.fixtures) || c.fixtures.some((f) => f.id === fx.id)) return renderPage.apply(this, arguments);
    const fixtures = c.fixtures;
    fixtures.push(fx);
    try { return renderPage.apply(this, arguments); } finally { const i = fixtures.indexOf(fx); if (i >= 0) fixtures.splice(i, 1); }
  };
  if (typeof window.hub.on === 'function') window.hub.on('match-recorded', async (event) => {
    const fx = S && S.career && S.career.uxRanked && S.career.uxRanked.fixture;
    if (!fx || fx.id !== event.fixtureId) return;
    try {
      const state = await window.hub.getState();
      if (state && state.career) { S = state; message = ''; draw(); } // eslint-disable-line no-global-assign
    } catch (err) {
      console.error(err);
      if (typeof showToast === 'function') showToast(tl('Could not load the ranked result.'), 'error');
    }
  });
  if (typeof render === 'function') render();
})();
