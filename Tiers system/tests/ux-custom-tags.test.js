'use strict';
const assert = require('assert');
const CustomTags = require('../src/engine/ux-custom-tags');

const titles = {
  TIER: { challenger: 1 },
  KINDS: {},
  titleKey: (title) => 'k:' + title.k + ':' + title.y + ':' + title.h,
  choices: (player) => (player.titles || []).map((title) => ({ key: titles.titleKey(title), display: title.h }))
};
const engine = {
  playerById: (s, id) => s.players.find((p) => p.id === id),
  teamById: (s, id) => s.teams.find((t) => t.id === id),
  placeBet: () => ({ ok: false, error: 'base action' }),
  advance(s) {
    s.events.push({ id: 2, kind: 'open', stage: 'done', standings: [{ teamId: 1, placement: 1 }, { teamId: 2, placement: 2 }] });
  },
  startNextSeason(s) {
    s.events = [];
  }
};
CustomTags.install(engine, { titles });
const request = (s, data) => engine.placeBet(s, 'uxtag:' + JSON.stringify(data), 0, 0, 0);
const career = () => ({
  mode: 'player', userPlayerId: 1, userTeamId: 1, currentDate: '2030-01-01',
  teams: [{ id: 1, playerIds: [1, 2] }, { id: 2, playerIds: [3] }],
  players: [{ id: 1, titles: [] }, { id: 2, titles: [] }, { id: 3, titles: [] }],
  events: [{ id: 1, kind: 'open', stage: 'done', standings: [{ teamId: 1, placement: 1 }] }]
});

{
  const s = career();
  const created = request(s, { a: 'create', name: 'Regional Winner', kind: 'open', place: 1 });
  assert(created.ok);
  assert.strictEqual(s.players[0].titles.length, 0, 'completed tournaments before tag creation are not awarded retroactively');
  engine.advance(s);
  assert.deepStrictEqual(s.players[0].titles, [{ k: 'custom', y: 0, h: 'Regional Winner' }]);
  assert.strictEqual(s.players[1].titles.length, 1, 'every eligible player on the placing team earns the tag');
  assert.strictEqual(s.players[2].titles.length, 0, 'players on other teams do not earn it');
  assert.strictEqual(titles.KINDS.custom.text, '{host}');
  assert.strictEqual(titles.TIER.custom, 0.5);

  const equipped = request(s, { a: 'equip', key: 'k:custom:0:Regional Winner' });
  assert(equipped.ok);
  assert.strictEqual(s.locker.title, 'k:custom:0:Regional Winner');
  assert(request(s, { a: 'equip', key: 'k:custom:0:not-earned' }).ok === false);

  const reloaded = JSON.parse(JSON.stringify(s));
  engine.uxCustomTags.scan(reloaded);
  assert.strictEqual(reloaded.players[0].titles.length, 1, 'reloading and rescanning does not duplicate earned tags');
}

{
  const s = career();
  assert.strictEqual(request(s, { a: 'create', name: '<script>', kind: 'open', place: 1 }).ok, false);
  assert.strictEqual(request(s, { a: 'create', name: 'Invalid place', kind: 'open', place: 0 }).ok, false);
  assert.strictEqual(request(s, { a: 'create', name: 'Bad type', kind: 'nope', place: 1 }).ok, false);
  assert.strictEqual(request(s, { a: 'get' }).rules.length, 0);
}

{
  const s = career();
  request(s, { a: 'create', name: 'Season Star', kind: 'open', place: 1 });
  s.events.push({ id: 2, kind: 'open', stage: 'done', standings: [{ teamId: 1, placement: 1 }] });
  engine.startNextSeason(s);
  assert.strictEqual(s.players[0].titles.length, 1, 'season rollover scans completed events before the engine clears them');
}
