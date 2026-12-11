'use strict';
// Simulated ranked queues. Ratings belong to players and are independent for each playlist.
const START = 1660, DUEL_START = 1200, VERSION = 3, MAX_DAILY = 100;
const FORMATS = ['1v1', '2v2', '3v3'];
const ELO_K = { '1v1': 6, '2v2': 16, '3v3': 7 };
const MATCH_BONUS = { '1v1': 0.02, '2v2': 0.035, '3v3': 0.07 };
const development = typeof window === 'undefined' ? require('./ux-development') : null;
const RANK_NAMES = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Champion', 'Grand Champion'];
const ROMAN = ['I', 'II', 'III', 'IV'];
const CUTOFFS = {
  '1v1': [-100, 146, 200, 260, 320, 380, 440, 500, 560, 620, 680, 740, 800, 875, 920, 995, 1054, 1100, 1175, 1224, 1284, 1342],
  '2v2': [-100, 169, 229, 292, 353, 413, 472, 533, 586, 641, 706, 766, 833, 915, 994, 1075, 1195, 1315, 1435, 1575, 1715, 1860],
  '3v3': [-100, 167, 231, 280, 340, 400, 460, 520, 580, 640, 705, 760, 835, 915, 980, 1075, 1195, 1315, 1435, 1575, 1715, 1864]
};
const startingRating = (format) => format === '1v1' ? DUEL_START : START;
function rank(mmr, format) {
  const cutoffs = CUTOFFS[format];
  let tier = cutoffs.length - 1;
  while (tier > 0 && mmr < cutoffs[tier]) tier--;
  if (tier === cutoffs.length - 1) return 'Supersonic Legend';
  const division = Math.max(0, Math.min(3, Math.floor((mmr - cutoffs[tier]) * 4 / (cutoffs[tier + 1] - cutoffs[tier]))));
  return RANK_NAMES[Math.floor(tier / 3)] + ' ' + ROMAN[tier % 3] + ' Division ' + ROMAN[division];
}
function store(state) {
  const data = state.uxRanked || (state.uxRanked = { players: {}, history: [] });
  if (data.version !== VERSION) {
    if (data.version === 2) {
      for (const entry of Object.values(data.players || {})) delete entry['1v1'];
    } else data.players = {};
    data.version = VERSION;
  }
  if (!data.auto) data.auto = {};
  return data;
}
const exactRating = (state, id, format) => {
  const data = state.uxRanked;
  const current = data && (data.version === VERSION || (data.version === 2 && format !== '1v1'));
  const entry = current ? ((data.players || {})[id] || {})[format] : undefined;
  return entry == null ? startingRating(format) : entry;
};
const rating = (state, id, format) => Math.round(exactRating(state, id, format));
function leaderboard(state, format) {
  if (!FORMATS.includes(format)) return [];
  return (state.players || []).filter((p) => !p.retired && Number.isSafeInteger(p.id) && p.name)
    .map((p) => ({ id: p.id, name: p.name, mmr: rating(state, p.id, format) }))
    .sort((a, b) => b.mmr - a.mmr || a.name.localeCompare(b.name) || a.id - b.id).slice(0, 100);
}

function balancedSides(state, format, players) {
  const size = players.length / 2, values = players.map((p) => rating(state, p.id, format));
  const total = values.reduce((sum, value) => sum + value, 0);
  let best = null, difference = Infinity;
  for (let mask = 0; mask < (1 << (players.length - 1)); mask++) {
    const home = [players[0]], away = [];
    let sum = values[0];
    for (let i = 1; i < players.length; i++) {
      if (mask & (1 << (i - 1))) { home.push(players[i]); sum += values[i]; }
      else away.push(players[i]);
    }
    if (home.length !== size) continue;
    const gap = Math.abs(total - 2 * sum);
    if (gap < difference) { best = [home, away]; difference = gap; }
  }
  return best;
}

function matchmake(state, format, playerId, rand, manual) {
  if (!state || !Array.isArray(state.players) || !Array.isArray(state.teams)) return { ok: false, error: 'No career is open.' };
  if (!FORMATS.includes(format)) return { ok: false, error: 'Unknown ranked playlist.' };
  const club = state.teams.find((t) => t.id === state.userTeamId);
  const id = playerId;
  if (!Number.isSafeInteger(id)) return { ok: false, error: 'Choose a valid player.' };
  const player = state.players.find((p) => p.id === id && !p.retired);
  if (!player || (state.mode === 'player' ? player.id !== state.userPlayerId : !club || !(club.playerIds || []).includes(player.id))) {
    return { ok: false, error: 'Choose an active player from your club.' };
  }
  const home = state.teams.find((t) => t.id === player.teamId);
  if (!home || !home.region) return { ok: false, error: 'This player has no matchmaking region.' };
  if (!Number.isFinite(player.rating)) return { ok: false, error: 'This player has no valid skill rating.' };
  const region = home.region.replace(/_b$/, '');
  const teamIds = new Set(state.teams.filter((t) => !t.national && !t.nation && t.region && t.region.replace(/_b$/, '') === region).map((t) => t.id));
  const size = Number(format[0]);
  const candidates = state.players.filter((p) => p.id !== id && (!manual || p.id !== state.userPlayerId) && !p.retired && Number.isFinite(p.rating) &&
    (teamIds.has(p.teamId) || (p.teamId === -1 && typeof p.home === 'string' && p.home.replace(/_b$/, '') === region)));
  if (candidates.length < size * 2 - 1) return { ok: false, error: 'Not enough active players in this region for this playlist.' };

  syncResets(state);
  const target = rating(state, id, format);
  const pool = candidates.map((p) => ({ p, distance: Math.abs(rating(state, p.id, format) - target), tie: rand() }))
    .sort((a, b) => a.distance - b.distance || a.tie - b.tie).slice(0, size * 2 - 1).map((x) => x.p);
  return { ok: true, sides: balancedSides(state, format, [player].concat(pool)) };
}

function finish(state, format, sides, won, record = true) {
  const average = (side, value) => side.reduce((sum, p) => sum + value(p), 0) / side.length;
  const ratings = sides.map((side) => average(side, (p) => exactRating(state, p.id, format)));
  const expected = 1 / (1 + Math.pow(10, (ratings[1] - ratings[0]) / 400));
  const delta = ELO_K[format] * ((won ? 1 : 0) - expected), updates = [];
  const changes = sides.map((side, index) => side.map((p) => {
    const before = exactRating(state, p.id, format);
    const change = (index ? -delta : delta) + MATCH_BONUS[format];
    const after = Math.max(0, before + ((index === 0) === won ? change : Math.min(0, change)));
    updates.push({ id: p.id, after });
    return { id: p.id, name: p.name, before: Math.round(before), after: Math.round(after) };
  }));
  const data = store(state);
  for (const p of updates) {
    if (!data.players[p.id]) data.players[p.id] = {};
    data.players[p.id][format] = p.after;
  }
  if (development) for (const side of sides) for (const p of side) development.work(p, state.currentDate, 'ranked');
  const match = { date: state.currentDate, format, won, sides: changes };
  if (record) {
    data.history.push(match);
    if (data.history.length > 20) data.history.shift();
  }
  return { ok: true, rankedMatch: match };
}

function winChance(sides, date) {
  const strength = sides.map((side) => side.reduce((sum, p) => sum + p.rating - (development ? Math.floor(development.fatigue(p, date) / 20) : 0), 0) / side.length);
  return Math.max(0.1, Math.min(0.9, 1 / (1 + Math.pow(10, (strength[1] - strength[0]) / 30))));
}
function simulated(state, format, playerId, rand) {
  const found = matchmake(state, format, playerId, rand, false);
  if (!found.ok) return found;
  return finish(state, format, found.sides, rand() < winChance(found.sides, state.currentDate));
}
function queue(state, format, playerId, rand = Math.random) {
  if (state && state.uxRanked && state.uxRanked.pending) return { ok: false, error: 'Finish or cancel your queued ranked match first.' };
  return simulated(state, format, playerId, rand);
}

function setAuto(state, playerId, games, formats, maxFatigue) {
  if (!state || !Array.isArray(state.players) || !Array.isArray(state.teams)) return { ok: false, error: 'No career is open.' };
  const club = state.teams.find((t) => t.id === state.userTeamId);
  const player = state.players.find((p) => p.id === playerId && !p.retired);
  if (!Number.isSafeInteger(playerId) || !player || (state.mode === 'player' ? playerId !== state.userPlayerId : !club || !(club.playerIds || []).includes(playerId))) return { ok: false, error: 'Choose an active player from your club.' };
  if (!Number.isInteger(games) || games < 0 || games > MAX_DAILY) return { ok: false, error: 'Choose between 0 and 100 games per day.' };
  if (maxFatigue != null && (!Number.isInteger(maxFatigue) || maxFatigue < 0 || maxFatigue > 100)) return { ok: false, error: 'Choose a fatigue limit between 0 and 100.' };
  if (!Array.isArray(formats) || formats.some((f) => !FORMATS.includes(f)) || new Set(formats).size !== formats.length || (games > 0 && !formats.length)) return { ok: false, error: 'Choose at least one valid playlist.' };
  syncResets(state);
  const data = store(state), old = data.auto[playerId];
  data.auto[playerId] = { games, formats: formats.slice(), maxFatigue: maxFatigue == null ? null : maxFatigue, cursor: old ? old.cursor || 0 : 0, lastDay: state.currentDate, lastPlayed: 0, error: '' };
  return { ok: true };
}
function setAutoSquad(state, games, formats, maxFatigue) {
  const club = state && Array.isArray(state.teams) && state.teams.find((t) => t.id === state.userTeamId);
  if (!club || !Array.isArray(state.players)) return { ok: false, error: 'No career is open.' };
  const ids = state.mode === 'player' ? [state.userPlayerId] : (club.playerIds || []).filter((id) => state.players.some((p) => p.id === id && !p.retired));
  if (!ids.length) return { ok: false, error: 'Choose an active player from your club.' };
  for (const id of ids) {
    const result = setAuto(state, id, games, formats, maxFatigue);
    if (!result.ok) return result;
  }
  return { ok: true };
}
function autoOrder(formats) {
  const weights = formats.map((format) => format === '3v3' && formats.length > 1 ? 2 : 5);
  const counts = formats.map(() => 0), order = [];
  for (let i = 0, total = weights.reduce((sum, weight) => sum + weight, 0); i < total; i++) {
    let best = -1;
    for (let j = 0; j < formats.length; j++) {
      if (counts[j] >= weights[j]) continue;
      if (best < 0 || (counts[j] + 1) * weights[best] < (counts[best] + 1) * weights[j]) best = j;
    }
    counts[best]++;
    order.push(formats[best]);
  }
  return order;
}
function dailyRandom(day, key) {
  let seed = 2166136261;
  for (const c of day + ':' + key) { seed ^= c.charCodeAt(0); seed = Math.imul(seed, 16777619); }
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function nextQuarter(date) {
  const year = Number(date.slice(0, 4)), month = Number(date.slice(5, 7));
  return new Date(Date.UTC(year, Math.floor((month - 1) / 3) * 3 + 3, 1, 12)).toISOString().slice(0, 10);
}
function resetError(state) {
  if (!state || !Array.isArray(state.players) || !validDate(state.startDate) || !validDate(state.currentDate) || state.startDate > state.currentDate) {
    return 'Cannot apply ranked resets: the career dates or player list are invalid.';
  }
  const through = state.uxRanked && state.uxRanked.resetThrough;
  if (through != null && (!validDate(through) || through < state.startDate || through > state.currentDate)) {
    return 'Cannot apply ranked resets: the last reset date is invalid.';
  }
  if (nextQuarter(through || state.startDate) <= state.currentDate) {
    const ids = new Set();
    for (const player of state.players) {
      if (!player || !Number.isSafeInteger(player.id) || ids.has(player.id)) return 'Cannot apply ranked resets: player IDs are invalid or duplicated.';
      ids.add(player.id);
    }
  }
  return '';
}
function syncResets(state) {
  const error = resetError(state);
  if (error) throw new Error(error);
  const data = store(state);
  let through = data.resetThrough || state.startDate;
  for (let date = nextQuarter(through); date <= state.currentDate; date = nextQuarter(date)) {
    for (const player of state.players) {
      if (!data.players[player.id]) data.players[player.id] = {};
      for (const format of FORMATS) {
        const before = exactRating(state, player.id, format);
        const reduction = 90 + Math.floor(dailyRandom(date, 'reset:' + player.id + ':' + format)() * 21);
        data.players[player.id][format] = Math.max(0, Math.min(1660, before - reduction));
      }
    }
    through = date;
    data.lastReset = date;
  }
  data.resetThrough = through;
  return { ok: true };
}
function worldDaily(state) {
  syncResets(state);
  const data = store(state);
  if (data.worldDay === state.currentDate) return [];
  const club = state.teams.find((t) => t.id === state.userTeamId);
  const excluded = new Set((club && club.playerIds) || []);
  excluded.add(state.userPlayerId);
  const teams = new Map(state.teams.filter((t) => !t.national && !t.nation && t.region).map((t) => [t.id, t]));
  const regions = new Map(), missing = [];
  for (const p of state.players) {
    if (p.retired || excluded.has(p.id) || p.teamId === state.userTeamId) continue;
    const team = teams.get(p.teamId);
    const region = team ? team.region : p.teamId === -1 ? p.home : null;
    if (!Number.isSafeInteger(p.id) || !Number.isFinite(p.rating) || typeof region !== 'string' || !region) {
      missing.push(p.name || String(p.id)); continue;
    }
    if (development && development.fatigue(p, state.currentDate) >= development.AI_REST) continue;
    const key = region.replace(/_b$/, '');
    if (!regions.has(key)) regions.set(key, []);
    regions.get(key).push(p);
  }
  const rand = dailyRandom(state.currentDate, 'world'), stats = [], errors = [];
  if (missing.length) errors.push(missing.length + ' active players have no valid skill rating or matchmaking region.');
  for (const [region, players] of regions) {
    const targets = new Map(players.map((player) => [player.id, 5 + Math.floor(rand() * 96)]));
    for (const format of FORMATS) {
      const size = Number(format[0]), needed = size * 2;
      if (players.length < needed) {
        errors.push(region + ': not enough active non-club players for ' + format + '.');
        continue;
      }
      const entries = players.map((player) => ({ player, target: format === '3v3' ? Math.round(targets.get(player.id) * 0.4) : targets.get(player.id), played: 0 }));
      for (let round = 0; round < MAX_DAILY; round++) {
        const available = entries.filter((entry) => entry.played < entry.target);
        if (available.length < needed) break;
        for (const entry of available) { entry.tie = rand(); entry.mmr = rating(state, entry.player.id, format); }
        // Prioritize players with fewer games, then find their nearest available ratings.
        available.sort((a, b) => a.mmr - b.mmr || a.tie - b.tie);
        const priority = available.slice().sort((a, b) => a.played - b.played || a.tie - b.tie);
        for (const anchor of priority) {
          if (available.length < needed) break;
          const index = available.indexOf(anchor);
          if (index < 0) continue;
          const group = available.splice(index, 1);
          let left = index - 1, right = index;
          while (group.length < needed) {
            const a = available[left], b = available[right];
            const takeLeft = a && (!b || anchor.mmr - a.mmr < b.mmr - anchor.mmr ||
              (anchor.mmr - a.mmr === b.mmr - anchor.mmr && a.tie < b.tie));
            if (takeLeft) { group.push(available.splice(left, 1)[0]); left--; right--; }
            else group.push(available.splice(right, 1)[0]);
          }
          const sides = balancedSides(state, format, group.map((x) => x.player));
          finish(state, format, sides, rand() < winChance(sides, state.currentDate), false);
          for (const entry of group) entry.played++;
        }
      }
      stats.push({ region, format, players: entries });
    }
  }
  data.worldErrors = errors;
  data.worldDay = state.currentDate;
  return stats;
}
// Room kept for a scrim today or tomorrow, so ranked games never fill the fatigue limit before it is played.
function scrimReserve(state, player) {
  const scrims = state.uxScrims, limit = new Date(state.currentDate + 'T12:00:00Z');
  limit.setUTCDate(limit.getUTCDate() + 1);
  const last = limit.toISOString().slice(0, 10);
  if (!scrims || !Array.isArray(scrims.list)) return 0;
  const club = state.teams.find((t) => t.id === state.userTeamId);
  if (!club || !(club.playerIds || []).includes(player.id) && player.id !== state.userPlayerId) return 0;
  return scrims.list.filter((x) => x.status === 'scheduled' && x.date <= last).reduce((sum, x) => sum + development.LOAD.scrim * ((x.bo + 1) >> 1), 0);
}
function daily(state) {
  syncResets(state);
  const data = store(state);
  for (const [key, config] of Object.entries(data.auto)) {
    if (!config.games || config.lastDay === state.currentDate) continue;
    config.lastDay = state.currentDate;
    config.lastPlayed = 0; config.error = '';
    const rand = dailyRandom(state.currentDate, key);
    const order = autoOrder(config.formats);
    for (let i = 0; i < config.games; i++) {
      if (config.maxFatigue != null && development) {
        const p = state.players.find((x) => x.id === Number(key));
        if (p && development.fatigue(p, state.currentDate) + development.LOAD.ranked + scrimReserve(state, p) > config.maxFatigue) break;
      }
      const format = order[config.cursor % order.length];
      const result = simulated(state, format, Number(key), rand);
      if (!result.ok) {
        config.error = result.error;
        if (result.error === 'Choose an active player from your club.') config.games = 0;
        break;
      }
      config.cursor++; config.lastPlayed++;
    }
  }
  worldDaily(state);
}

function prepare(state, format, playerId, rand = Math.random) {
  if (state && state.uxRanked && state.uxRanked.pending) return { ok: false, error: 'Finish or cancel your queued ranked match first.' };
  if (state && state.pendingMatch != null) return { ok: false, error: 'Finish the current match first.' };
  const found = matchmake(state, format, playerId, rand, true);
  if (!found.ok) return found;
  if (!state.players.some((p) => p.id === state.userPlayerId && !p.retired)) return { ok: false, error: 'Your playable career player is unavailable.' };
  const opponentTeam = state.teams.find((t) => t.id !== state.userTeamId && found.sides[1].some((p) => p.teamId === t.id)) ||
    state.teams.find((t) => t.id !== state.userTeamId && t.region === (state.teams.find((x) => x.id === state.userTeamId) || {}).region);
  if (!opponentTeam) return { ok: false, error: 'No opposing club is available for this match.' };
  const fx = { id: state.nextId++, ranked: true, eventId: null, stage: 'ranked', homeId: state.userTeamId, awayId: opponentTeam.id,
    date: state.currentDate, played: false, userPlayed: false, bestOf: 1, games: [], homeWins: 0, awayWins: 0, homeGoals: 0, awayGoals: 0 };
  const data = store(state);
  data.fixture = fx;
  data.pending = { format, sides: found.sides.map((side) => side.map((p) => p.id)) };
  return { ok: true, fixtureId: fx.id };
}

function install(engine) {
  const advance = engine.advance;
  if (typeof advance === 'function') engine.advance = function rankedAdvance(state, rand, mode) {
    syncResets(state);
    let result = { stopped: 'day' };
    for (let i = 0, days = mode === 'next' ? 200 : 1; i < days && result.stopped === 'day'; i++) {
      const before = state.currentDate;
      result = advance.call(this, state, rand, 'day');
      if (state.currentDate !== before) daily(state);
    }
    return result;
  };
  const fixtureById = engine.fixtureById;
  engine.fixtureById = function rankedFixture(state, id) {
    const fx = state && state.uxRanked && state.uxRanked.fixture;
    return fx && fx.id === id ? fx : fixtureById.apply(this, arguments);
  };
  const sideLineup = engine.sideLineup, lineupFor = engine.lineupFor;
  engine.sideLineup = function rankedSide(state, fx) {
    const pending = state && state.uxRanked && state.uxRanked.pending;
    return fx && fx.ranked && pending ? [state.userPlayerId].concat(pending.sides[0].slice(1)) : sideLineup.apply(this, arguments);
  };
  engine.lineupFor = function rankedLineup(state, team, fx) {
    const pending = state && state.uxRanked && state.uxRanked.pending;
    if (fx && fx.ranked && pending && team) return team.id === fx.homeId ? engine.sideLineup(state, fx) : pending.sides[1].slice();
    return lineupFor.apply(this, arguments);
  };
  const apply = engine.applyUserResult;
  engine.applyUserResult = function rankedResult(state, fx, result) {
    if (!fx || !fx.ranked) return apply.apply(this, arguments);
    const data = state.uxRanked, pending = data && data.pending;
    if (!pending || fx !== data.fixture || fx.played) return { error: 'This ranked match is no longer pending.' };
    if (!result || !Number.isSafeInteger(result.teamGoals) || !Number.isSafeInteger(result.oppGoals) || result.teamGoals < 0 || result.oppGoals < 0 || result.teamGoals === result.oppGoals || result.abandoned || result.estimated) return { error: 'The ranked result is incomplete.' };
    const sides = pending.sides.map((ids) => ids.map((id) => state.players.find((p) => p.id === id)));
    if (sides.some((side) => side.some((p) => !p))) return { error: 'A ranked player is missing; the result was not recorded.' };
    syncResets(state);
    const won = result.teamGoals > result.oppGoals;
    const recorded = finish(state, pending.format, sides, won).rankedMatch;
    recorded.score = [result.teamGoals, result.oppGoals];
    fx.homeGoals = result.teamGoals; fx.awayGoals = result.oppGoals;
    fx.homeWins = won ? 1 : 0; fx.awayWins = won ? 0 : 1;
    fx.games = [{ homeGoals: fx.homeGoals, awayGoals: fx.awayGoals }];
    fx.played = true; fx.userPlayed = true;
    data.pending = null;
    return { seriesOver: true, gameNo: 1, bestOf: 1, homeWins: fx.homeWins, awayWins: fx.awayWins };
  };
  const next = engine.nextUserSeries;
  engine.nextUserSeries = function rankedNext(state, rand, fixtureId) {
    const fx = state && state.uxRanked && state.uxRanked.fixture;
    return fx && fx.id === fixtureId ? null : next.apply(this, arguments);
  };
  const placeBet = engine.placeBet;
  engine.placeBet = function rankedQueue(state, kind) {
    if (typeof kind !== 'string' || kind.indexOf('uxrank:') !== 0) return placeBet.apply(this, arguments);
    let request;
    try { request = JSON.parse(kind.slice(7)); } catch (e) { return { ok: false, error: 'Invalid ranked request.' }; }
    if (!request) return { ok: false, error: 'Invalid ranked request.' };
    if (request.a === 'sync') {
      const error = resetError(state);
      return error ? { ok: false, error } : syncResets(state);
    }
    if (request.a === 'queue') return queue(state, request.format, request.playerId);
    if (request.a === 'prepare') return prepare(state, request.format, request.playerId);
    if (request.a === 'auto') return setAuto(state, request.playerId, request.games, request.formats, request.maxFatigue == null ? null : request.maxFatigue);
    if (request.a === 'auto-squad') return setAutoSquad(state, request.games, request.formats, request.maxFatigue == null ? null : request.maxFatigue);
    if (request.a === 'cancel') {
      if (!state || !state.uxRanked || !state.uxRanked.pending) return { ok: false, error: 'There is no ranked match to cancel.' };
      if (state.pendingMatch != null) return { ok: false, error: 'Close the Rocket League match first.' };
      state.uxRanked.pending = null;
      state.uxRanked.fixture = null;
      return { ok: true };
    }
    return { ok: false, error: 'Invalid ranked request.' };
  };
}

module.exports = { START, DUEL_START, MAX_DAILY, FORMATS, rank, rating, leaderboard, queue, prepare, setAuto, setAutoSquad, daily, worldDaily, syncResets, install };
