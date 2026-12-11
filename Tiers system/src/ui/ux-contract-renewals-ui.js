(function () {
  'use strict';
  if (window.__uxContractRenewalsUI || typeof C !== 'function' || typeof render !== 'function' ||
      typeof closeModal !== 'function' || typeof document === 'undefined') return;
  window.__uxContractRenewalsUI = true;

  const isNewRenewal = (message) => message && message.data &&
    message.data.contractKind === 'renew' && message.data.resolution === 'accepted';
  const career = C();
  const seen = new Set((career.inbox || []).filter(isNewRenewal).map((message) => message.id));
  const originalRender = render;

  render = function renderWithRenewalClose() {
    const current = C();
    const root = document.getElementById('modal-root');
    for (const message of current.inbox || []) {
      if (!isNewRenewal(message) || seen.has(message.id)) continue;
      seen.add(message.id);
      const player = (current.players || []).find((item) => item.id === message.data.playerId);
      if (root && root.innerHTML.trim() && player && (root.textContent || '').includes(player.name)) {
        closeModal();
        break;
      }
    }
    return originalRender.apply(this, arguments);
  };
})();
