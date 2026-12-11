'use strict';

function renewalReply(reply) {
  return reply && reply.kind === 'contract' && reply.data && reply.data.contractKind === 'renew';
}

function addInboxMessage(state, message) {
  if (!Array.isArray(state.inbox)) state.inbox = [];
  state.inbox.push({ id: state.nextId++, date: state.currentDate, unread: true, resolved: false, ...message });
  if (state.inbox.length > 120) state.inbox.splice(0, state.inbox.length - 120);
}

function publishRenewalResult(engine, state, reply, newMessages) {
  const data = reply.data;
  const player = engine.playerById(state, data.playerId);
  if (!player || player.retired || player.teamId !== state.userTeamId) return;

  const resolution = data.accepted ? 'accepted' : 'rejected';
  const details = {
    kind: 'renew',
    contractKind: 'renew',
    refId: data.refId,
    playerId: data.playerId,
    resolution
  };
  const matchingMessage = data.accepted
    ? newMessages.find((message) => message.type === 'transfer_done' && message.link === 'squad' && String(message.title || '').includes(player.name))
    : newMessages.find((message) => message.type === 'contract_rejected' &&
      ((message.data && message.data.playerId === data.playerId) || String(message.title || '').includes(player.name)));

  if (matchingMessage) {
    matchingMessage.data = { ...(matchingMessage.data || {}), ...details };
    return;
  }

  const money = typeof engine.fmtMoney === 'function' ? engine.fmtMoney(data.wage) : String(data.wage);
  if (data.accepted) {
    addInboxMessage(state, {
      type: 'transfer_done',
      title: player.name + ' signs a new deal',
      body: player.name + ' has agreed an extension: ' + data.seasons + ' season(s) at ' + money + '/wk.',
      link: 'squad',
      data: details
    });
    return;
  }

  addInboxMessage(state, {
    type: 'contract_rejected',
    title: player.name + ' rejects your contract renewal',
    body: (data.reason || 'The player rejected your offer.') +
      (data.outOfPatience ? ' You can approach them again next season.' : ' You can make another offer.'),
    data: details,
    link: 'contract:renew:' + data.refId,
    actionable: !data.outOfPatience
  });
}

function install(engine) {
  if (!engine || engine.__uxContractRenewals || typeof engine.startNextSeason !== 'function') return engine;
  const startNextSeason = engine.startNextSeason;
  const advance = engine.advance;

  engine.startNextSeason = function startNextSeasonWithRenewals(state) {
    if (!state || state.mode === 'player' || !Array.isArray(state.pendingReplies)) {
      return startNextSeason.apply(this, arguments);
    }

    const renewals = state.pendingReplies.filter((reply) =>
      reply && reply.kind === 'contract' && reply.data && reply.data.contractKind === 'renew');
    if (!renewals.length) return startNextSeason.apply(this, arguments);

    const season = state.season;
    const protectedPlayers = new Map();
    for (const reply of renewals) {
      const player = engine.playerById(state, reply.data.playerId);
      if (!player || player.retired || player.teamId !== state.userTeamId) continue;
      const seasons = Number(player.contractSeasons);
      if (!Number.isFinite(seasons) || seasons <= 1) {
        protectedPlayers.set(player.id, player.contractSeasons);
        player.contractSeasons = 2;
      }
    }

    let result;
    try {
      result = startNextSeason.apply(this, arguments);
    } catch (error) {
      for (const [id, seasons] of protectedPlayers) {
        const player = engine.playerById(state, id);
        if (player) player.contractSeasons = seasons;
      }
      throw error;
    }

    if (state.season === season) {
      for (const [id, seasons] of protectedPlayers) {
        const player = engine.playerById(state, id);
        if (player) player.contractSeasons = seasons;
      }
      return result;
    }

    const pending = Array.isArray(state.pendingReplies) ? state.pendingReplies : [];
    const pendingIds = new Set(pending.map((reply) => reply && reply.id));
    const retained = renewals.filter((reply) => {
      const player = engine.playerById(state, reply.data.playerId);
      return player && !player.retired && player.teamId === state.userTeamId && !pendingIds.has(reply.id);
    });
    state.pendingReplies = pending.concat(retained);
    return result;
  };
  if (typeof advance === 'function') {
    engine.advance = function advanceWithRenewalMessages(state) {
      if (!state || state.mode === 'player' || !Array.isArray(state.pendingReplies)) {
        return advance.apply(this, arguments);
      }

      const renewals = state.pendingReplies.filter(renewalReply).map((reply) => ({
        id: reply.id,
        data: { ...reply.data }
      }));
      if (!renewals.length) return advance.apply(this, arguments);

      const previousIds = new Set((state.inbox || []).map((message) => message.id));
      const result = advance.apply(this, arguments);
      const pendingIds = new Set((state.pendingReplies || []).map((reply) => reply && reply.id));
      const newMessages = (state.inbox || []).filter((message) => !previousIds.has(message.id));

      for (const reply of renewals) {
        if (pendingIds.has(reply.id) || typeof reply.data.accepted !== 'boolean') continue;
        publishRenewalResult(engine, state, reply, newMessages);
      }
      return result;
    };
  }
  engine.__uxContractRenewals = true;
  return engine;
}

module.exports = { install };
