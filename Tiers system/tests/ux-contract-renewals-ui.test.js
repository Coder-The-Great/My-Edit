'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'ux-contract-renewals-ui.js'), 'utf8');

function createPage(text) {
  const modal = { innerHTML: text, textContent: text };
  const career = { players: [{ id: 8, name: 'Test Player' }], inbox: [] };
  let closed = 0;
  const page = {
    window: {},
    document: { getElementById: () => modal },
    C: () => career,
    closeModal() { closed++; modal.innerHTML = ''; modal.textContent = ''; },
    render() {}
  };
  vm.runInNewContext(source, page);
  return { page, career, modal, closed: () => closed };
}

const { page, career, closed } = createPage('Test Player contract renewal');
page.render();
assert.strictEqual(closed(), 0, 'an existing modal remains open before the signing is complete');
career.inbox.push({
  id: 20,
  type: 'transfer_done',
  data: { contractKind: 'renew', playerId: 8, resolution: 'accepted' }
});
page.render();
assert.strictEqual(closed(), 1, 'a completed renewal closes its player contract modal');

const unrelated = createPage('Board expectations');
unrelated.career.inbox.push({
  id: 21,
  type: 'transfer_done',
  data: { contractKind: 'renew', playerId: 8, resolution: 'accepted' }
});
unrelated.page.render();
assert.strictEqual(unrelated.closed(), 0, 'a completed renewal does not close an unrelated modal');
console.log('ux-contract-renewals-ui ok');
