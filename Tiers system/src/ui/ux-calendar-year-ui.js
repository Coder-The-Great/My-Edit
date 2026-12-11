// Limit the calendar legend without changing the events used by the grid or other screens.
(function () {
  'use strict';
  if (window.__uxCalendarYearUI) return;
  if (typeof calendarBigHtml !== 'function' || typeof calEventList !== 'function' || typeof C !== 'function') return;
  window.__uxCalendarYearUI = true;

  const addDays = (date, n) => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const addYear = (date) => { const d = new Date(date + 'T12:00:00Z'); d.setUTCFullYear(d.getUTCFullYear() + 1); return d.toISOString().slice(0, 10); };
  function seasonEvents(all) {
    const c = C(), official = c.events || [], native = (c.baseTournaments && c.baseTournaments.nativeEvents) || [];
    const starts = official.concat(native).map((e) => e.startDate).filter(Boolean).sort();
    const anchor = starts.length ? addDays(starts[0], -31) : (c.startDate ? addYearOffset(c.startDate, (c.season || 1) - 1) : c.currentDate.slice(0, 4) + '-01-01');
    const end = addYear(anchor);
    const from = c.season === 1 && c.startDate ? c.startDate : anchor;
    const officialIds = new Set(official.filter((e) => e.id != null).map((e) => e.id));
    return all.filter((e) => {
      if (e.scrim || e.kind === 'scrim' || e.kind === 'duel' || e.kind === 'show' || e.kind === 'smatch') return false;
      if (e.season != null && e.season !== c.season) return false;
      if (officialIds.has(e.id)) return true;
      return !!e.startDate && e.startDate >= from && e.startDate < end;
    });
  }
  function addYearOffset(date, n) {
    const d = new Date(date + 'T12:00:00Z');
    d.setUTCFullYear(d.getUTCFullYear() + n);
    return d.toISOString().slice(0, 10);
  }

  let legendPending = false;
  const oList = calEventList;
  calEventList = function () { // eslint-disable-line no-global-assign
    const all = oList.apply(this, arguments);
    if (!legendPending) return all;
    legendPending = false;
    return seasonEvents(all);
  };
  const oPage = calendarBigHtml;
  calendarBigHtml = function () { // eslint-disable-line no-global-assign
    const previous = legendPending;
    legendPending = true;
    try { return oPage.apply(this, arguments); } finally { legendPending = previous; }
  };
  try { render(); } catch (e) { /* no career open yet */ }
})();
