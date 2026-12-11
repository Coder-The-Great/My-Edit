'use strict';

const assert = require('assert');
const renewals = require('../src/engine/ux-contract-renewals');
const path = require('path');
const APP = path.join(__dirname, '..', '..', 'app_extracted');
const engine = require('../src/engine/btier-state').wrapEngine(
  require(path.join(APP, 'engine', 'league.js')),
  { events: require(path.join(APP, 'engine', 'events.js')), log: () => {} }
);
const real = require(path.join(APP, 'data', 'rlcs-2027.json'));
let seed = 1;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

const state = engine.generateLeague({
  teamName: real.regions[0].teams[0].name,
  real,
  startDate: engine.careerStartFor(2027),
  calendar: 'rlcs',
  economy: 'real'
}, rand);
const team = engine.teamById(state, state.userTeamId);
const original = engine.playerById(state, team.playerIds[0]);
team.wageBudget = 1000000;
const extra = state.players.find((player) => player.teamId >= 0 && player.teamId !== team.id && !player.retired);
const formerTeam = engine.teamById(state, extra.teamId);
formerTeam.playerIds = formerTeam.playerIds.filter((id) => id !== extra.id);
extra.teamId = team.id;
team.playerIds.push(extra.id);
original.contractSeasons = 1;

const info = engine.contractInfo(state, 'renew', original.id, rand);
assert(!info.error, info.error);
const submitted = engine.attemptContract(state, 'renew', original.id, info.demand * 2, 3, rand);
assert(submitted.ok && submitted.submitted, JSON.stringify(submitted));
const reply = state.pendingReplies.find((item) => item.data && item.data.playerId === original.id);
assert(reply && reply.data.accepted, 'the test renewal is accepted');
const acceptedWage = reply.data.wage;
const acceptedSeasons = reply.data.seasons;

engine.startNextSeason(state, rand);

const renewedPlayer = engine.playerById(state, original.id);
assert.strictEqual(renewedPlayer.teamId, state.userTeamId, 'the player stays with the club while renewal is pending');
assert.strictEqual(renewedPlayer.contractSeasons, 1, 'an expiring contract receives a one-season grace period');
assert(state.pendingReplies.some((item) => item.id === reply.id), 'the accepted renewal reply survives the season rollover');

for (let i = 0; i < 10 && state.pendingReplies.some((item) => item.id === reply.id); i++) {
  engine.advance(state, rand, 'day');
}
assert(!state.pendingReplies.some((item) => item.id === reply.id), 'the renewal reply is processed');
assert.strictEqual(renewedPlayer.wage, acceptedWage);
assert.strictEqual(renewedPlayer.contractSeasons, acceptedSeasons);
const signedMail = state.inbox.find((item) => item.type === 'transfer_done' && item.data && item.data.playerId === original.id);
assert(signedMail, 'the signed renewal email is marked for the UI');
assert.strictEqual(signedMail.data.resolution, 'accepted');

function rejectionEngine(withNativeMail) {
  const player = { id: 8, name: 'Test Player', teamId: 3 };
  const engineStub = {
    startNextSeason() {},
    playerById: (s, id) => s.players.find((item) => item.id === id),
    advance(s) {
      if (withNativeMail) {
        s.inbox.push({
          id: s.nextId++,
          type: 'contract_rejected',
          title: player.name + ' rejects your terms',
          data: { kind: 'renew', refId: player.id, playerId: player.id }
        });
      }
      s.pendingReplies = [];
    }
  };
  const rejectionState = {
    players: [player],
    userTeamId: 3,
    currentDate: '2027-01-02',
    nextId: 20,
    inbox: [],
    pendingReplies: [{
      id: 19,
      kind: 'contract',
      data: {
        contractKind: 'renew',
        refId: player.id,
        playerId: player.id,
        accepted: false,
        reason: 'The offer was too low.',
        outOfPatience: false
      }
    }]
  };
  renewals.install(engineStub);
  engineStub.advance(rejectionState);
  return rejectionState.inbox;
}

const fallbackMail = rejectionEngine(false);
assert.strictEqual(fallbackMail.length, 1, 'a rejected renewal gets an inbox email if the engine omits it');
assert.strictEqual(fallbackMail[0].type, 'contract_rejected');
assert.strictEqual(fallbackMail[0].data.resolution, 'rejected');
assert(fallbackMail[0].body.includes('The offer was too low.'));

const nativeMail = rejectionEngine(true);
assert.strictEqual(nativeMail.length, 1, 'an existing game rejection email is not duplicated');
assert.strictEqual(nativeMail[0].data.resolution, 'rejected');
console.log('ux-contract-renewals: rollover renewal resolved');
