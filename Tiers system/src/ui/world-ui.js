// World editor: Tier B regions (EU B, NA B, ...) next to the Tier A ones, edited exactly like Tier A (club name / tag / colours / logo,
// swap players, custom players). The game's openWorld() loads the Tier A base; the Tier B base is added here (data: window.__btierWorldBase,
// supplied by the injector). Saving and applying edits is handled in the main process by src/engine/btier-world.js.
(function () {
  'use strict';
  if (window.__uxWorldUI) return;
  if (typeof openWorld !== 'function') return;
  window.__uxWorldUI = true;
  const origOpen = openWorld;
  openWorld = async function () { // eslint-disable-line no-global-assign
    const r = await origOpen.apply(this, arguments);
    try {
      const add = window.__btierWorldBase;
      const extra = window.__btierWorldExtraA; // the 16 extra Tier A clubs of each region: a region has 32
      if (typeof wEd !== 'undefined' && wEd && Array.isArray(wEd.base) && extra) {
        for (const r of wEd.base) { const x = extra[r.id]; if (Array.isArray(x) && x.length && !r.teams.some((t) => t.name === x[0].name)) r.teams = r.teams.concat(JSON.parse(JSON.stringify(x))); }
        render();
      }
      if (typeof wEd !== 'undefined' && wEd && Array.isArray(wEd.base) && Array.isArray(add) && add.length && !wEd.base.some((x) => /_b$/.test(x.id))) {
        wEd.base = wEd.base.concat(JSON.parse(JSON.stringify(add)));
        render();
      }
    } catch (e) { /* editor stays Tier A only */ }
    return r;
  };
  if (typeof wRoster !== 'function' || typeof wAssign !== 'function' || typeof wTeamPanelHtml !== 'function' || typeof wPickHtml !== 'function' || typeof wPickListHtml !== 'function') return;

  const removed = () => wEd.world.removedPlayers || (wEd.world.removedPlayers = []);
  const released = () => wEd.world.releasedPlayers || (wEd.world.releasedPlayers = []);
  const release = (ref) => {
    if (ref && ref.startsWith('r:') && !removed().includes(ref) && !released().includes(ref)) released().push(ref);
  };
  const forgetRelease = (ref) => { wEd.world.releasedPlayers = released().filter((r) => r !== ref); };
  wAssign = function (team, slot, ref) { // eslint-disable-line no-global-assign
    const roster = wRoster(team), old = roster[slot], source = wPlacement().get(ref);
    if (old === ref || removed().includes(ref) || slot > roster.length || (slot === roster.length && roster.length >= 5)) return;
    if (source && source.team === team) {
      if (slot === roster.length) return;
      roster[source.slot] = old;
    } else if (source) {
      const other = wRoster(source.team);
      if (old) other[source.slot] = old;
      else other.splice(source.slot, 1);
      wSetRoster(source.team, other);
    } else {
      release(old);
    }
    roster[slot] = ref;
    forgetRelease(ref);
    wSetRoster(team, roster);
  };

  const teamPanel = wTeamPanelHtml;
  wTeamPanelHtml = function () { // eslint-disable-line no-global-assign
    let html = teamPanel.apply(this, arguments);
    const roster = wTeam && wBaseTeam(wTeam) ? wRoster(wTeam) : [];
    html = html.replace(/(<button class="btn ghost sm" data-action="w-slot" data-slot="(\d+)">[\s\S]*?<\/button>)/g,
      (match, button, slot) => button + '<button class="btn ghost sm" data-action="ux-world-remove" data-slot="' + slot + '">' + esc(tl('Remove from squad')) + '</button>');
    if (wTeam && wBaseTeam(wTeam) && roster.length < 5) {
      html = html.replace('<div class="wed-squad">', '<button class="btn primary sm" data-action="w-slot" data-slot="' + roster.length + '">' + esc(tl('Add player')) + '</button><div class="wed-squad">');
    }
    return html;
  };

  const pick = wPickHtml;
  wPickHtml = function () { // eslint-disable-line no-global-assign
    if (!wPick || wPick.slot < wRoster(wPick.team).length) return pick.apply(this, arguments);
    return '<div class="wed-panel"><div class="wed-pick-head">' + esc(tl('Add a player to {club}', { club: wTeamName(wPick.team) })) + '</div>' +
      '<div class="wed-acts"><button class="btn primary sm" data-action="w-pick-new">' + esc(tl('Make a new player for this place')) + '</button>' +
      '<button class="btn ghost sm" data-action="w-pick-cancel">' + esc(tl('Cancel')) + '</button></div>' +
      '<input id="w-search" class="wed-search" type="text" placeholder="' + esc(tl('Search every player by name')) + '" value="' + esc(wQuery) + '">' +
      '<div class="wed-pick-list" id="w-pick-list">' + wPickListHtml() + '</div></div>';
  };
  wPickListHtml = function () { // eslint-disable-line no-global-assign
    const query = wQuery.trim().toLowerCase(), placement = wPlacement();
    const refs = wEd.world.players.map((p) => 'c:' + p.id)
      .concat(wEd.base.flatMap((r) => r.teams.flatMap((t) => t.players.map((p) => p.ref))))
      .concat((wEd.freeAgents || []).map((p) => p.ref));
    const matches = refs.map((ref) => wPlayerView(ref)).filter((p) => p && (!query || p.name.toLowerCase().includes(query)));
    const rows = matches.slice(0, 80).map((p) => {
      const gone = removed().includes(p.ref), place = placement.get(p.ref);
      const detail = gone ? tl('Removed from world') : place ? wTeamName(place.team) :
        p.made || p.freeAgent || p.ref.startsWith('f:') || released().includes(p.ref) ? tl('Free agent') : tl('Left the game');
      const select = gone ? '' : '<button class="wed-pick-row" data-action="w-pick" data-ref="' + esc(p.ref) + '">' + wFaceHtml(p) +
        '<span class="wed-man-text"><span class="wed-man-name">' + esc(p.name) + '</span><span class="wed-man-sub">' + esc(detail) + '</span></span></button>';
      const action = p.ref.startsWith('c:') ? '' : '<button class="btn ghost sm" data-action="' + (gone ? 'ux-world-restore' : 'ux-world-delete') +
        '" data-ref="' + esc(p.ref) + '">' + esc(tl(gone ? 'Restore player' : 'Remove from world')) + '</button>';
      return '<div class="wed-acts">' + (select || '<span>' + esc(p.name + ' · ' + detail) + '</span>') + action + '</div>';
    }).join('');
    return (rows || '<div class="wed-empty">' + esc(tl('Nobody by that name.')) + '</div>') +
      (matches.length > 80 ? '<div class="pre-note">' + esc(tl('{n} more · type more of a name to find them.', { n: matches.length - 80 })) + '</div>' : '');
  };

  document.addEventListener('click', (event) => {
    const el = event.target.closest && event.target.closest('[data-action]');
    if (!el || !wEd) return;
    const action = el.dataset.action;
    if (!['ux-world-remove', 'ux-world-delete', 'ux-world-restore', 'w-squad-reset'].includes(action)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (action === 'ux-world-remove') {
      const roster = wRoster(wTeam), slot = Number(el.dataset.slot);
      if (!Number.isInteger(slot) || slot < 0 || slot >= roster.length) return;
      release(roster[slot]); roster.splice(slot, 1); wSetRoster(wTeam, roster);
    } else if (action === 'ux-world-delete') {
      const ref = el.dataset.ref, place = wPlacement().get(ref);
      if (place) { const roster = wRoster(place.team); roster.splice(place.slot, 1); wSetRoster(place.team, roster); }
      if (!removed().includes(ref)) removed().push(ref);
      forgetRelease(ref);
    } else if (action === 'ux-world-restore') {
      const ref = el.dataset.ref;
      wEd.world.removedPlayers = removed().filter((r) => r !== ref);
      release(ref);
    } else {
      const official = wOfficialRoster(wTeam).filter((ref) => !removed().includes(ref)).slice(0, 5);
      official.forEach((ref, slot) => wAssign(wTeam, slot, ref));
      const roster = wRoster(wTeam);
      roster.slice(official.length).forEach(release);
      wSetRoster(wTeam, roster.slice(0, official.length));
    }
    render(); wSaveSoon();
  }, true);
})();
