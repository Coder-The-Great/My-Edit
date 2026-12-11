(function () {
  'use strict';
  if (window.__uxTransferWindowsUI || typeof worldEdHtml !== 'function' || typeof wLeftHtml !== 'function' || typeof wRightHtml !== 'function') return;
  window.__uxTransferWindowsUI = true;
  const ed = worldEdHtml, left = wLeftHtml, right = wRightHtml;
  worldEdHtml = function () { // eslint-disable-line no-global-assign
    return ed.apply(this, arguments).replace('class="pre wed"', wTab === 'transfer-windows' ? 'class="pre wed tn-page"' : 'class="pre wed"').replace('</div><div id="w-status"', '<button class="wed-tab' + (wTab === 'transfer-windows' ? ' on' : '') + '" data-transfer-window="tab">' + tl('Transfers') + '</button></div><div id="w-status"');
  };
  wLeftHtml = function () { return wTab === 'transfer-windows' ? '<div class="tn-side">' + tl('Transfer windows') + '</div>' : left.apply(this, arguments); }; // eslint-disable-line no-global-assign
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const daysInMonth = (month) => new Date(Date.UTC(2001, month, 0)).getUTCDate();
  const pad = (n) => String(n).padStart(2, '0');
  function dateField(window, index, field, label) {
    const [month, day] = window[field].split('-').map(Number);
    const select = (part, options, value) => '<select class="tn-in" aria-label="' + esc(tl(label + ' ' + part)) + '" data-transfer-field="' + field + '" data-transfer-part="' + part + '" data-index="' + index + '">' +
      options.map(([n, name]) => '<option value="' + n + '"' + (n === value ? ' selected' : '') + '>' + esc(tl(name)) + '</option>').join('') + '</select>';
    return '<div class="tn-field"><span class="tn-label">' + tl(label) + '</span><div class="tn-fields">' +
      select('month', months.map((name, i) => [i + 1, name]), month) +
      select('day', Array.from({ length: daysInMonth(month) }, (_, i) => [i + 1, String(i + 1)]), day) + '</div></div>';
  }
  wRightHtml = function () { // eslint-disable-line no-global-assign
    if (wTab !== 'transfer-windows') return right.apply(this, arguments);
    const windows = wEd.world.transferWindows, custom = Array.isArray(windows);
    const errors = custom ? window.__uxTransferRules.validate(windows) : [];
    const rows = custom && !errors.length ? windows.map((w, i) => '<div class="tn-fields">' + dateField(w, i, 'from', 'Start') + dateField(w, i, 'to', 'End') +
      '<button class="tn-btn danger" type="button" data-transfer-window="remove" data-index="' + i + '">' + tl('Remove') + '</button></div>').join('') : '';
    return '<div class="tn-ui"><div class="tn-card"><h2>' + tl('Transfer windows') + '</h2><p class="tn-desc">' + tl('Set recurring annual dates for careers created from this world. The end date is included; an end before the start crosses New Year. February 29 is not supported.') + '</p>' +
      (!window.__uxTransferAvailable ? '<p role="alert">' + tl('Custom transfer windows are unavailable. Restart the Modifier and pause briefly at the beta screen before continuing.') + '</p>' : '') +
      (errors.length ? '<p role="alert">' + esc(tl(errors[0])) + ' ' + tl('Use game defaults to clear the invalid windows.') + '</p>' : '') +
      '<button class="tn-btn" type="button" data-transfer-window="toggle">' + tl(custom ? 'Use game defaults' : 'Use custom windows') + '</button>' +
      (custom && !errors.length ? '<p class="tn-desc">' + tl('Transfers are closed outside these windows. No windows means transfers are always closed.') + '</p>' + rows +
        '<button class="tn-btn" type="button" data-transfer-window="add">' + tl('Add window') + '</button>' : '') + '</div></div>';
  };
  function refresh() { wSaveSoon(); render(); }
  document.addEventListener('click', (event) => {
    const el = event.target.closest && event.target.closest('[data-transfer-window]');
    if (!el || !wEd) return;
    const action = el.dataset.transferWindow;
    event.preventDefault(); event.stopImmediatePropagation();
    if (action === 'tab') { wTab = 'transfer-windows'; render(); return; }
    if (wTab !== 'transfer-windows') return;
    if (action === 'toggle') {
      if (Array.isArray(wEd.world.transferWindows)) delete wEd.world.transferWindows;
      else if (!window.__uxTransferAvailable) { showToast(tl('Custom transfer windows are unavailable. Restart the Modifier.'), 'error'); return; }
      else wEd.world.transferWindows = [];
    } else if (action === 'add') {
      const windows = wEd.world.transferWindows;
      const dates = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2001, 0, i + 1)).toISOString().slice(5, 10));
      const from = dates.find((date) => !window.__uxTransferRules.validate(windows.concat({ from: date, to: date })).length);
      if (!from) { showToast(tl('Every day is already covered by a transfer window.'), 'error'); return; }
      windows.push({ from, to: from });
    } else if (action === 'remove') wEd.world.transferWindows.splice(Number(el.dataset.index), 1);
    else return;
    refresh();
  }, true);
  document.addEventListener('change', (event) => {
    const el = event.target;
    if (!el || !el.dataset || !el.dataset.transferField || !wEd || wTab !== 'transfer-windows') return;
    const index = Number(el.dataset.index), field = el.dataset.transferField, part = el.dataset.transferPart, windows = wEd.world.transferWindows;
    if (!Array.isArray(windows) || !windows[index] || !['from', 'to'].includes(field) || !['month', 'day'].includes(part)) return;
    let [month, day] = windows[index][field].split('-').map(Number);
    if (part === 'month') { month = Number(el.value); day = Math.min(day, daysInMonth(month)); }
    else day = Number(el.value);
    const next = windows.map((w, i) => i === index ? { ...w, [field]: pad(month) + '-' + pad(day) } : w);
    const errors = window.__uxTransferRules.validate(next);
    if (errors.length) { showToast(tl(errors[0]), 'error'); render(); return; }
    wEd.world.transferWindows = next;
    refresh();
  }, true);
})();
