'use strict';
// 128-club regions (Europe, North America): pick the clubs that come on top of the 64-club pool, from the 2026 Open participants of
// <region>-candidates.json (Liquipedia). 64 more places per region plus a reserve. A club is skipped if its name or any player is already used
// (mod data, earlier picks) or curation.json excludes it. Game clubs that are not in the mod files are dropped at runtime by loadU64.
// usage: node select-u128.js  -> data-sources/<region>-u128.json, then: node fetch-players.js <region> u128 && node build-region.js <region> u128
const fs = require('fs');
const path = require('path');
const L = require('../src/engine/btier-loader');
const ds = path.join(__dirname, '..', 'data-sources');
const read = (f) => JSON.parse(fs.readFileSync(path.join(ds, f), 'utf8'));
const handle = (n) => String(n).toLowerCase().replace(/[^a-z0-9]/g, '') || String(n).toLowerCase();
const NEED = 64 + 20; // 64 active places and a reserve of 20
// some candidate names were saved as UTF-8 read as Latin-1 ("TÃ¤rÃ¤"): undo that
const fix = (s) => (/[ÃÂÅ][\u0080-\u00bf]/.test(s) ? Buffer.from(s, 'latin1').toString('utf8') : s);

const usedP = new Set();
const usedT = new Set();
const useTeam = (name, players) => { L.nameKeys(name).forEach((k) => usedT.add(k)); players.forEach((p) => usedP.add(handle(p.name))); };
for (const f of [L.EXTRA_FILE, L.DEFAULT_FILE, L.U64_FILE]) for (const r of L.loadRaw(f).regions) for (const t of r.teams) useTeam(t.name, t.players);

for (const region of L.BIG_REGIONS) {
  const cur = (read('curation.json')[region] || { exclude: {} }).exclude;
  const picked = [];
  for (const t of read(region + '-candidates.json')) {
    if (picked.length >= NEED) break;
    t.name = fix(t.name.replace(/\s*\([^)]*Team\)$/i, '')); // wiki disambiguation suffix, not part of the name
    const ps = ((t.latest && t.latest.players) || []).map((p) => ({ ...p, name: fix(p.name) }));
    if (ps.length === 3) t.latest.players = ps;
    if (t.name.length > 30) continue;
    const hs = ps.map((p) => handle(p.name));
    if (ps.length !== 3 || cur[t.name] || /[{}<>\[\]=]/.test(t.name + ps.map((p) => p.name).join('')) || L.nameKeys(t.name).some((k) => usedT.has(k)) || hs.some((h) => usedP.has(h)) || new Set(hs).size !== 3 || ps.some((p) => !/[\p{L}\p{N}]/u.test(p.name))) continue;
    useTeam(t.name, ps);
    picked.push(t);
  }
  fs.writeFileSync(path.join(ds, `${region}-u128.json`), JSON.stringify(picked, null, 1));
  console.log(`${region} ${picked.length}/${NEED}`);
}
