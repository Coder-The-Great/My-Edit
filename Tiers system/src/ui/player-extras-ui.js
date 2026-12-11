'use strict';
// Player Career screens for betting and content creators (engine: engine/player-extras.js). Injected after
// player-vanilla-ui.js, so it wraps whichever version of each screen the career ended up with.
(function () {
  if (window.__playerExtrasUI) return;
  if (typeof homeHtml !== 'function' || typeof betBook !== 'function' || typeof xRailHtml !== 'function' || typeof isPlayerMode !== 'function') return;
  window.__playerExtrasUI = true;
  const wrap = (name, make) => { if (typeof window[name] === 'function') window[name] = make(window[name]); };
  // draw one screen the way a manager sees it
  const asManager = (fn, self, args) => {
    const real = window.isPlayerMode;
    window.isPlayerMode = () => false;
    try { return fn.apply(self, args); } finally { window.isPlayerMode = real; }
  };

  const HELLO = 'Hey! I would love to work with you. Any interest in talking?';
  // Home: a Betting tile under the Notifications panel (where a manager has Scrims), so notifications give up some height
  const st = document.createElement('style');
  // Notifications keep their list (shorter on a low window) and the column simply grows, so Training moves down instead of the list being cut
  st.textContent = '.home-pair>.sc-col{display:flex;flex-direction:column;gap:16px;min-width:0}.sc-col.pt-bet-col>.notif-card{flex:1 0 auto}.sc-col.pt-bet-col .notif{height:clamp(215px,23vh,260px);overflow-y:auto}.sc-col>.pt-bet{flex:none}' +
    '.pt-bet .card-b{display:flex;justify-content:space-between;align-items:center;gap:10px;padding-top:0}.pt-bet b{font-size:1.05em}';
  document.head.appendChild(st);
  const betTile = () => {
    const b = betBook(), open = (b.cards || []).length;
    return '<div class="card fifa clickable pt-bet" data-action="see-all" data-key="bets" role="button" tabindex="0"><div class="card-h">' + esc(tl('Betting')) + '</div><div class="card-b"><span>' +
      esc(tl('Your money: {money}', { money: fmtMoney(b.budget || 0) })) + '</span><b>' + esc(open ? tl('{n} to bet on', { n: open }) : tl('Nothing to bet on yet')) + '</b></div></div>';
  };
  const tagTile = () => '<div class="card fifa clickable pt-tags" data-action="pt-tags" role="button" tabindex="0"><div class="card-h">' +
    esc(tl('Title tags')) + '</div><div class="card-b"><span>' + esc(tl('Create tags and choose one to wear')) + '</span></div></div>';
  wrap('homeHtml', (orig) => function () {
    const h = orig.apply(this, arguments);
    if (!S || !S.player || typeof notificationsCardHtml !== 'function') return h;
    const n = notificationsCardHtml();
    return n && h.indexOf(n) >= 0 ? h.replace(n, () => '<div class="sc-col pt-bet-col">' + n + betTile() + tagTile() + '</div>') : h;
  });
  // the book speaks of the player's money
  ['betsWindowHtml', 'betSlipHtml', 'betOpenHtml'].forEach((name) => wrap(name, (orig) => function () {
    const h = orig.apply(this, arguments);
    if (!isPlayerMode() || !h) return h;
    const money = fmtMoney(betBook().budget);
    return h.split(esc(tl('Transfer budget {money}', { money }))).join(esc(tl('Your money: {money}', { money })));
  }));

  // Y: the Chat page, the Message / Signed buttons and the offer box
  wrap('xRailHtml', (orig) => function () { return asManager(orig, this, arguments); });
  wrap('xCreatorBtnHtml', (orig) => function () { return asManager(orig, this, arguments); });
  wrap('xScreenHtml', (orig) => function () {
    return isPlayerMode() && xView === 'chat' ? asManager(orig, this, arguments) : orig.apply(this, arguments);
  });
  wrap('xChatFootHtml', (orig) => function () {
    // S.player, not isPlayerMode(): the Chat page around this is drawn the manager's way
    if (!S.player || !S.econ) return orig.apply(this, arguments);
    // a week of salary, less the creators already signed (the same figure the engine allows)
    const signed = ((S.social || {}).creators || []).reduce((a, c) => a + (c.signed || 0), 0);
    const room = Math.max(0, Math.floor((S.player.shop.salary || 0) * 12 / 52) - signed);
    const own = S.econ.wageRoom;
    S.econ.wageRoom = room;
    try {
      return orig.apply(this, arguments)
        .split(tl('Hey! We would love to have you on board. Any interest in talking?')).join(esc(tl(HELLO)))
        .split(tl('Wage budget left: {money} / week', { money: fmtMoney(room) })).join(esc(tl('From your own pay: {money} / week free', { money: fmtMoney(room) })))
        .split(tl('Increase the wage budget to accept this request.')).join(esc(tl('That is more than your pay covers.')));
    } finally { S.econ.wageRoom = own; }
  });
  wrap('xAnalyticsHtml', (orig) => function () {
    const h = orig.apply(this, arguments);
    return isPlayerMode() ? h.split(tl('No creators signed. Message one from Chat and their following counts with the squad.')).join(esc(tl('No creators signed. Message one from Chat: they cost part of your pay and bring you followers.'))) : h;
  });

  // Custom title tags: placement rules are career data; earned tags use the game's own title locker.
  const tagRequest = (request) => window.hub.placeBet({ kind: 'uxtag:' + JSON.stringify(request), ref: 0, teamId: 0, stake: 0 });
  let tagData = null;
  const tagKindName = (kind) => ({ any: tl('Any tournament'), worlds: tl('Worlds'), major: tl('Major'), open: tl('Regional/Open'), custom: tl('Custom tournaments') }[kind] || kind);
  const tagModal = () => {
    const choices = tagData.choices || [];
    const options = '<option value="">' + esc(tl('Automatic: wear your best title')) + '</option>' + choices.map((x) =>
      '<option value="' + esc(x.key) + '"' + (tagData.equipped === x.key ? ' selected' : '') + '>' + esc(x.display) + '</option>').join('');
    const rules = (tagData.rules || []).map((r) => '<div class="pt-tag-rule"><b>' + esc(r.name) + '</b><span>' +
      esc(tl('Top {place} in {kind}', { place: r.place, kind: tagKindName(r.kind) })) + '</span></div>').join('');
    const kindOptions = [['any', 'Any tournament'], ['worlds', 'Worlds'], ['major', 'Major'], ['open', 'Regional/Open'], ['custom', 'Custom tournaments']]
      .map(([value, name]) => '<option value="' + value + '">' + esc(tl(name)) + '</option>').join('');
    const places = Array.from({ length: 16 }, (_, i) => '<option value="' + (i + 1) + '">' + esc(tl('Top {place}', { place: i + 1 })) + '</option>').join('');
    return '<div class="modal pt-tag-modal"><div class="modal-h">' + esc(tl('Title tags')) + '</div><div class="modal-b">' +
      '<div class="pt-tag-note">' + esc(tl('New tags are earned from future tournament results.')) + '</div>' +
      '<label class="pt-tag-label">' + esc(tl('Wear a title you have earned')) + '<select id="pt-tag-choice">' + options + '</select></label>' +
      '<div class="btnrow"><button class="btn" data-action="pt-tag-equip">' + esc(tl('Wear selected')) + '</button></div>' +
      '<div class="pt-tag-head">' + esc(tl('Create a tag')) + '</div><div class="pt-tag-form">' +
      '<label class="pt-tag-label">' + esc(tl('Tag text')) + '<input id="pt-tag-name" maxlength="24" placeholder="' + esc(tl('My custom tag')) + '"></label>' +
      '<label class="pt-tag-label">' + esc(tl('Tournament')) + '<select id="pt-tag-kind">' + kindOptions + '</select></label>' +
      '<label class="pt-tag-label">' + esc(tl('Placement')) + '<select id="pt-tag-place">' + places + '</select></label>' +
      '</div><div class="btnrow"><button class="btn" data-action="pt-tag-create">' + esc(tl('Create tag')) + '</button></div>' +
      (rules ? '<div class="pt-tag-head">' + esc(tl('Your tag rules')) + '</div><div class="pt-tag-rules">' + rules + '</div>' : '') +
      (!choices.length ? '<div class="pt-tag-note">' + esc(tl('You have not earned any titles yet.')) + '</div>' : '') +
      '<div class="btnrow"><button class="btn ghost" data-action="close-modal">' + esc(tl('Close')) + '</button></div></div></div>';
  };
  async function openTagModal() {
    const result = await tagRequest({ a: 'get' });
    if (!result || !result.ok) { showToast((result && result.error) || tl('Could not load title tags.'), 'error'); return; }
    tagData = result;
    showModal(tagModal());
  }
  async function updateTag(action) {
    const result = await tagRequest(action);
    if (!result || !result.ok) { showToast((result && result.error) || tl('Could not update title tags.'), 'error'); return; }
    tagData = result;
    showModal(tagModal());
  }
  const tagStyle = document.createElement('style');
  tagStyle.textContent = '.pt-tags .card-b{display:flex;align-items:center;padding-top:0}.pt-tag-modal{max-width:680px;width:92vw}.pt-tag-label{display:grid;gap:6px;margin:10px 0;font-weight:700}.pt-tag-label input,.pt-tag-label select{font:inherit;padding:9px 11px;background:color-mix(in srgb,var(--text) 8%,transparent);color:inherit;border:1px solid var(--rule);border-radius:8px}.pt-tag-label select{color-scheme:dark}.pt-tag-label option{background:#1c2430;color:#e8ecf2}.pt-tag-form{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}.pt-tag-note{padding:9px 12px;color:var(--text-dim);font-size:var(--f-small)}.pt-tag-head{margin:18px 0 6px;font-weight:800}.pt-tag-rules{display:grid;gap:5px}.pt-tag-rule{display:flex;justify-content:space-between;gap:12px;padding:8px 10px;border-top:1px solid var(--rule)}.pt-tag-rule span{color:var(--text-dim);text-align:right}';
  document.head.appendChild(tagStyle);
  document.addEventListener('click', async (e) => {
    const el = e.target.closest && e.target.closest('[data-action="pt-tags"],[data-action="pt-tag-equip"],[data-action="pt-tag-create"]');
    if (!el) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    try {
      if (el.dataset.action === 'pt-tags') return await openTagModal();
      if (el.dataset.action === 'pt-tag-equip') return await updateTag({ a: 'equip', key: document.getElementById('pt-tag-choice').value });
      return await updateTag({
        a: 'create',
        name: document.getElementById('pt-tag-name').value,
        kind: document.getElementById('pt-tag-kind').value,
        place: Number(document.getElementById('pt-tag-place').value)
      });
    } catch (error) {
      showToast(error && error.message ? error.message : tl('Could not update title tags.'), 'error');
    }
  }, true);
  try { render(); } catch (e) { /* no career open yet */ }
})();
