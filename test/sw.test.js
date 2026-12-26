// node test/sw.test.js   Offline: install once, cut the network, everything still answers; back online, a new version is picked up.
const fs = require('fs'), path = require('path'), A = require('assert'), root = path.join(__dirname, '..'), base = 'https://x.test/workouts/';
let online = true, patchd = {}; const on = {}, stores = {}, abs = u => new URL(typeof u === 'string' ? u : u.url, base).href;
class Req { constructor(u) { this.url = abs(u); this.method = 'GET'; } }
const get = async u => { u = abs(u); if (!online) throw new TypeError('offline'); const f = u.slice(base.length) || 'index.html', p = path.join(root, f); return patchd[f] ? new Response(patchd[f]) : fs.existsSync(p) ? new Response(fs.readFileSync(p)) : new Response('', { status: 404 }); };
const cache = n => { const m = stores[n] ||= new Map(); return { put: async (k, r) => void m.set(abs(k), await r.arrayBuffer()), match: async k => m.has(abs(k)) ? new Response(m.get(abs(k))) : undefined, async add(q) { return this.addAll([q]); }, async addAll(l) { for (const q of l) { const r = await get(q); A(r.ok, abs(q)); await this.put(q, r); } } }; };
const self = { addEventListener: (t, f) => on[t] = f, skipWaiting() {}, clients: { claim() {} }, registration: { scope: base } };
new Function('self', 'caches', 'fetch', 'Request', 'location', fs.readFileSync(path.join(root, 'sw.js'), 'utf8'))(self, { open: async n => cache(n), keys: async () => Object.keys(stores), delete: async n => delete stores[n] }, get, Req, { origin: 'https://x.test' });
const run = async (t, e = {}) => { const w = []; let r; await on[t]({ ...e, waitUntil: p => w.push(p), respondWith: p => r = p }); const out = r && await r; await Promise.all(w); return out; };
const self_c = async () => cache('workouts-v1');
const ask = (u, mode) => run('fetch', { request: { url: abs(u), method: 'GET', mode } });
(async () => {
  stores['workouts-v0'] = new Map(); await run('install'); await run('activate'); A.deepEqual(Object.keys(stores), ['workouts-v1']);
  A(!await (await self_c()).match('demos/squat.webp')); await run('message', { data: 'demos' });
  online = false;
  A((await (await ask('demos/squat.webp')).arrayBuffer()).byteLength > 1000);
  for (const f of ['app.js', 'style.css', 'programs/index.json', 'programs/three-leg-days.json', 'programs/six-day-ppl.json']) A.equal(await (await ask(f)).text(), fs.readFileSync(path.join(root, f), 'utf8'));
  A.match(await (await ask('./?x=1', 'navigate')).text(), /<title>Workouts/);
  online = true; patchd['programs/three-leg-days.json'] = '{"new":1}';
  A.doesNotMatch(await (await ask('programs/three-leg-days.json')).text(), /"new"/); A.match(await (await ask('programs/three-leg-days.json')).text(), /"new"/);
  A.equal(await run('fetch', { request: { url: 'https://other.test/a', method: 'GET' } }), undefined);
  console.log('offline: all passed');
})().catch(e => { console.error('FAILED', e); process.exit(1); });
