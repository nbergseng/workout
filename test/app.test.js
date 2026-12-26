// node test/app.test.js   (needs jsdom)
const { JSDOM, VirtualConsole } = require('jsdom'), fs = require('fs'), A = require('assert'), path = require('path'), root = path.join(__dirname, '..');
process.env.TZ = 'America/Los_Angeles';
const file = f => fs.readFileSync(path.join(root, f), 'utf8'), errs = [];
function open(at, ls = {}, o = {}) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errs.push(e.message));
  const dom = new JSDOM(file('index.html').replace(/<script.*<\/script>|<link[^>]*>/g, ''), { runScripts: 'outside-only', url: 'https://x.test/workouts/', virtualConsole: vc });
  const w = dom.window, d = w.document, RD = w.Date; let off = new Date(at) - Date.now();
  w.Date = class extends RD { constructor(...a) { a.length ? super(...a) : super(RD.now() + off); } static now() { return RD.now() + off; } };
  for (const k in ls) w.localStorage.setItem(k, ls[k]);
  w.scrollTo = () => {}; w.matchMedia = () => ({ matches: true });
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  if (o.standalone != null) w.navigator.standalone = o.standalone;
  const shared = []; w.navigator.canShare = () => true; w.navigator.share = async x => { shared.push(await new Promise(r => { const f = new w.FileReader(); f.onload = () => r(f.result); f.readAsText(x.files[0]); })); };
  w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
  w.fetch = async (u, q) => u.startsWith('https://api.github.com/') ? hub(u.slice(22), q) : { ok: true, json: async () => JSON.parse(file(u)) };
  w.eval(file('app.js') + ';window.__t={restore,render}');
  const $ = s => { const e = d.querySelector(s); A(e, 'missing ' + s); return e; };
  return { w, $, d, shared, skip: ms => off += ms, tap: s => $(s).click(), txt: () => $('#view').textContent, log: () => JSON.parse(w.localStorage.getItem('workouts.log')),
    type: (s, v) => { const e = $(s); e.focus(); e.value = v; e.dispatchEvent(new w.Event('input', { bubbles: true })); },
    change: (s, v) => { const e = $(s); if (v != null) e.value = v; e.dispatchEvent(new w.Event('change', { bubbles: true })); },
    set(x, n, a, b) { this.type(`#w-${x}-${n}`, a); this.type(`#r-${x}-${n}`, b); this.tap(`#c-${x}-${n}`); },
    ls: () => Object.fromEntries(Object.keys(w.localStorage).map(k => [k, w.localStorage.getItem(k)])) };
}
// A stand-in for GitHub's contents API: one repo, one file, versions checked the way GitHub does.
const gh = { online: true, token: 'tok', priv: true, write: true, text: null, v: 0, puts: 0, calls: [] };
async function hub(u, q = {}) {
  gh.calls.push(`${q.method || 'GET'} ${u}`);
  if (!gh.online) throw new TypeError('offline');
  const say = (status, d) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => d, text: async () => d });
  if (q.headers.Authorization !== `Bearer ${gh.token}`) return say(401);
  if (!u.startsWith('/repos/me/log')) return say(404);
  if (u === '/repos/me/log') return say(200, { private: gh.priv });
  if (q.method !== 'PUT') return gh.text === null ? say(404) : q.headers.Accept.includes('raw') ? say(200, gh.text) : say(200, { sha: `v${gh.v}`, ...(gh.big ? { encoding: 'none', content: '' } : { encoding: 'base64', content: Buffer.from(gh.text).toString('base64').replace(/(.{60})/g, '$1\n') }) });
  if (!gh.write) return say(403);
  const b = JSON.parse(q.body);
  if (gh.text !== null && !b.sha) return say(422);
  if (gh.text !== null && b.sha !== `v${gh.v}`) return say(409);
  gh.text = Buffer.from(b.content, 'base64').toString(); gh.puts++; return say(200, { content: { sha: `v${++gh.v}` } });
}
const wait = ms => new Promise(r => setTimeout(r, ms)), ok = n => console.log('ok  ' + n);
(async () => {
  let p = open('2026-12-24T18:00:00-08:00', {}, { standalone: false }); await wait(40);
  A.match(p.txt(), /Upper, lighter.*0 of 22 sets.*about 60 min/); A.equal(p.$('#install').hidden, false); ok('opens on Thursday; Safari tab gets the Home Screen note');
  A.equal(p.d.querySelectorAll('.pair').length, 3); A.equal(p.d.querySelectorAll('.set').length, 26); A.match(p.txt(), /OptionalThe day is complete without these\.Cable Lat Pullover/);
  p.tap('#c-incline-dumbbell-press-1'); A.match(p.txt(), /Enter a weight, or 0/); A.deepEqual(p.w.localStorage.getItem('workouts.log'), null); ok('blank set refused');
  p.tap('#start'); p.skip(5 * 6e4); p.set('incline-dumbbell-press', 1, '60', '10'); A.equal(p.$('#bar').hidden, false); A.match(p.$('#bar').textContent, /0:0\dRest 2 min5 of 60 min/);
  A.equal(p.$('#w-incline-dumbbell-press-2').value, '60'); p.tap('#c-incline-dumbbell-press-2'); p.skip(121e3); await wait(550); A.match(p.$('#bar').textContent, /2:0\dReady.*7 of 60/); ok('workout clock, rest timer, one-tap second set');
  p.set('pec-deck', 1, '120', '15'); A.match(p.$('#bar').textContent, /Now: Reverse Pec Deck/); p.set('reverse-pec-deck', 1, '80', '20'); A.match(p.$('#bar').textContent, /Rest 1–2 min/); ok('pair: straight to the partner, then rest');
  p = open('2026-12-24T18:20:30-08:00', p.ls()); await wait(40); A.match(p.txt(), /4 of 22/); A.match(p.$('#bar').textContent, /20 of 60 min/); ok('reload keeps sets and clock');
  p.type('#r-incline-dumbbell-press-2', '9'); p.tap('#c-incline-dumbbell-press-2'); let S = '2026-12-21_three-leg-days_upper-light'; A.equal(p.log().sessions[S].entries['incline-dumbbell-press'].sets[2].r, 9);
  await wait(750); p.d.activeElement.blur(); p.tap('#c-incline-dumbbell-press-2'); A.equal(p.log().sessions[S].entries['incline-dumbbell-press'].sets[2], undefined); A.equal(p.$('#r-incline-dumbbell-press-2').value, '9'); p.tap('#c-incline-dumbbell-press-2'); A.match(p.txt(), /4 of 22/); ok('edit, undo, redo');
  p.tap('#i-lat-pulldown'); p.tap('#s-1'); A.match(p.txt(), /Pull-Up/); p.tap('#usual'); p.set('lat-pulldown', 1, '0', '8'); A.match(p.log().sessions[S].entries['lat-pulldown'].name, /Pull-Up/);
  p.tap('#i-cable-curl'); p.$('#own').value = '<i>Rope</i> curl'; p.tap('#own-go'); A(!p.d.querySelector('#view h2 i')); A.match(p.txt(), /<i>Rope<\/i> curl/); ok('swap, make usual, own exercise');
  p.tap('#t-week'); A.match(p.txt(), /5 of 88 sets/); A.match(p.txt(), /Upper body5 of 48/); A.match(p.txt(), /Legs0 of 34/); ok('week: 88 sets, 48 upper, 34 legs with 6 calves, 6 core');
  p.tap('#t-prog'); p.change('#w-legs-single', '6'); A.equal(p.$('#w-legs-single').value, '6'); A.equal(p.$('#w-full-body').value, '5'); p.change('#w-legs-single', '1'); A.equal(p.$('#w-legs-squat').value, '6'); p.tap('#t-day'); p.tap('#d-1'); A.match(p.txt(), /Legs, single leg/); p.tap('#d-5'); A.match(p.txt(), /Full body/); ok('move workouts, trading places');
  p.tap('#t-prog'); p.tap('#backup'); await wait(80); A.match(p.txt(), /Backed up as/); const b = p.shared[0]; A.equal(JSON.parse(b).schema, 1);
  const q = open('2026-12-26T09:00:00-08:00'); await wait(40); q.tap('#t-prog'); A.match(q.w.__t.restore('{"a":1}'), /not a workout backup/); A.match(q.w.__t.restore(b), /Restored 1 workout/); A.match(q.w.__t.restore(b), /already here/); q.w.__t.render(); A.match(q.txt(), /1 workout on this device/); A.equal(q.$('#w-legs-squat').value, '6'); ok('backup restores on a clean device, twice is harmless');
  p.tap('#p-six-day-ppl'); p.tap('#t-day'); for (const [w, n] of [[1, 16], [2, 17], [3, 15], [4, 17], [5, 20], [6, 16], [0, 1]]) { p.tap('#d-' + w); A.equal(p.d.querySelectorAll('.set').length, n); } p.tap('#d-1'); A.match(p.txt(), /Pec Deck.*First time at 8–10 reps. At 12–15, Dec 24: 120 × 15/); ok('old program: 16 17 15 17 20 16 sets, history shows across programs');
  p.tap('#t-prog'); p.tap('#p-three-leg-days');
  p = open('2027-01-07T18:00:00-08:00', p.ls()); await wait(40); A.match(p.txt(), /Last time, Dec 24, 2026: 60 × 10, 9/); A.match(p.txt(), /Pull-Up/); p.set('incline-dumbbell-press', 1, '65', '8'); A.equal(p.$('#w-incline-dumbbell-press-2').value, '65');
  p.tap('#wk-prev'); p.tap('#wk-prev'); p.tap('#d-4'); A.match(p.txt(), /5 of 22/); ok('two weeks later: last time, usual swap, past weeks');
  p = open('2026-12-23T18:00:00-08:00'); await wait(40); for (const x of ['deadlift', 'leg-press', 'seated-leg-curl', 'roman-chair-leg-raise']) for (const n of [1, 2, 3]) { p.set(x, n, '100', '8'); p.skip(18e4); } A.match(p.txt(), /All 12 sets done in 33 minutes/); A.equal(p.$('#bar').hidden, true); ok('finished workout shows its time');
  p = open('2026-12-27T09:00:00-08:00'); await wait(40); p.tap('#c-stationary-bike-1'); A.match(p.txt(), /Ride logged/); p.tap('#t-week'); A.match(p.txt(), /60 min on the bike/); ok('Sunday bike');
  p = open('2026-12-26T09:00:00-08:00'); await wait(40); A.match(p.txt(), /Full body, higher reps.*Stop 2 or 3 reps short/); p.set('barbell-back-squat', 1, '135', '12'); p.set('bench-press', 1, '115', '12');
  p = open('2026-12-28T18:00:00-08:00', p.ls()); await wait(40); A.equal(p.$('#w-barbell-back-squat-1').value, ''); A.match(p.txt(), /First time at 4–6 reps. At 10–12, Dec 26[^:]*: 135 × 12/); p.set('barbell-back-squat', 1, '225', '5'); p.tap('#d-2'); A.equal(p.$('#w-bench-press-1').value, '');
  p = open('2027-01-02T09:00:00-08:00', p.ls()); await wait(40); A.equal(p.$('#w-barbell-back-squat-1').value, '135'); A.equal(p.$('#r-barbell-back-squat-1').value, '12'); p.tap('#i-barbell-back-squat'); A.match(p.$('#sheet').textContent, /Dec 28, 2026, for 4–6225 × 5/); p.set('barbell-back-squat', 1, '140', '12');
  p = open('2027-01-04T18:00:00-08:00', p.ls()); await wait(40); A.equal(p.$('#w-barbell-back-squat-1').value, '225'); A.equal(p.$('#r-barbell-back-squat-1').value, '5'); ok('heavy and high-rep days keep separate numbers');
  // sets
  p = open('2026-12-26T09:00:00-08:00'); await wait(40); const F = '2026-12-21_three-leg-days_full-body';
  p.tap('#more-bench-press'); A.match(p.txt(), /0 of 14 sets, about 50 min as planned/); p.$('#c-bench-press-4'); p.tap('#less-bench-press'); p.tap('#less-bench-press'); A.match(p.txt(), /0 of 12 sets/); A(!p.d.querySelector('#c-bench-press-3'));
  p.set('bench-press', 1, '115', '12'); p.set('bench-press', 2, '115', '11'); p.tap('#t-week'); A.match(p.txt(), /2 of 87 sets/); A.match(p.txt(), /Chest2 of 11/); p.tap('#t-day'); ok('plus and minus: rows, day total and weekly muscle total follow');
  p.tap('#less-bench-press'); A.match(p.txt(), /Set 2 is already logged: 115 × 11/); A.equal(p.log().sessions[F].entries['bench-press'].sets[2].r, 11); p.tap('#uncut-bench-press'); A(!/already logged/.test(p.txt())); A.match(p.txt(), /2 of 12/);
  p.tap('#less-bench-press'); p.tap('#cut-bench-press'); A.equal(p.log().sessions[F].entries['bench-press'].sets[2], undefined); A.match(p.txt(), /1 of 11/); A.equal(p.$('#less-bench-press').disabled, true); ok('a logged set goes only after a yes; never below one');
  for (const [x, n] of [['barbell-back-squat', 3], ['chest-supported-row', 3], ['cable-curl', 2]]) for (let i = 1; i <= n; i++) p.set(x, i, '50', '12'); p.set('triceps-pressdown', 1, '50', '12'); A.equal(p.$('#bar').hidden, false);
  p.tap('#less-triceps-pressdown'); A.match(p.txt(), /All 10 sets done/); A.equal(p.$('#bar').hidden, true); p.tap('#more-triceps-pressdown'); A.match(p.txt(), /10 of 11/); A.equal(p.$('#bar').hidden, false); p.set('triceps-pressdown', 2, '50', '10'); A.match(p.txt(), /All 11 sets done/); ok('cutting the last open set finishes the workout; adding one reopens it');
  p.tap('#t-prog'); p.tap('#backup'); await wait(80); const g = open('2026-12-26T12:00:00-08:00'); await wait(40); g.w.__t.restore(p.shared[0]); g.w.__t.render(); A.match(g.txt(), /All 11 sets done/); ok('backup carries set changes');
  p = open('2027-01-02T09:00:00-08:00', p.ls()); await wait(40); A.match(p.txt(), /0 of 13 sets, about 50 min(?! as)/); A.equal(p.d.querySelectorAll('[id^=c-bench-press]').length, 3); p.tap('#more-bench-press'); p.tap('#wk-prev'); A.match(p.txt(), /All 11 sets done/); A.equal(p.d.querySelectorAll('[id^=c-bench-press]').length, 1); ok('next week starts from the plan; past weeks keep theirs');
  // optional exercises
  p = open('2026-12-23T18:00:00-08:00'); await wait(40); const G = '2026-12-21_three-leg-days_legs-deadlift';
  p.set('leg-extension', 1, '90', '15'); A.match(p.txt(), /0 of 12 sets/); p.skip(3e5); for (const x of ['deadlift', 'leg-press', 'seated-leg-curl', 'roman-chair-leg-raise']) for (const n of [1, 2, 3]) { p.skip(18e4); p.set(x, n, '100', '8'); }
  A.match(p.txt(), /All 12 sets done in 41 minutes\.Plus 1 optional set\./); A.equal(p.$('#bar').hidden, true); A.equal(p.$('#d-3').getAttribute('aria-label'), 'Wed, Legs, deadlift, 12 of 12 sets done'); ok('day completes with extras open; one done early does not count toward it');
  p.skip(6e5); p.set('leg-extension', 2, '90', '14'); A.equal(p.$('#bar').hidden, false); A.match(p.$('#bar').textContent, /Rest 1–2 min51 of 60 min/); p.tap('#more-standing-calf-raise'); A.equal(p.$('#bar').hidden, false);
  p.skip(301e3); await wait(550); A.equal(p.$('#bar').hidden, true); A.match(p.txt(), /All 12 sets done in 41 minutes\.Plus 2 optional sets, 51 minutes in all/);
  for (const n of [1, 2, 3]) p.set('standing-calf-raise', n, '200', '12'); A.equal(p.$('#bar').hidden, true); A.equal(p.log().sessions[G].entries['standing-calf-raise'].optional, true); ok('an extra after finishing brings the rest timer back, then it goes by itself');
  p.tap('#t-week'); A.match(p.txt(), /12 of 88 sets/); A.match(p.txt(), /plus 5 optional sets/); A.match(p.txt(), /Quads5 of 14/); A.match(p.txt(), /Calves3 of 6/); p.tap('#t-day'); p.tap('#d-1'); p.set('hip-adduction', 1, '100', '15'); p.tap('#t-week'); A.match(p.txt(), /Inner thighs1 extra/); ok('weekly plan unchanged; logged extras count per muscle');
  p.tap('#t-prog'); A.match(p.txt(), /Hip Thrust2 × 8–12, optional/); p.tap('#backup'); await wait(80); const o = open('2026-12-23T22:00:00-08:00'); await wait(40); o.w.__t.restore(p.shared[0]); o.tap('#t-week'); A.match(o.txt(), /12 of 88 sets/); A.match(o.txt(), /plus 6 optional sets/); ok('backup carries optional sets');
  p = open('2027-01-01T18:00:00-08:00', p.ls()); await wait(40); A.match(p.txt(), /Leg Extension.*Last time, Dec 23, 2026: 90 × 15, 14/); ok('an extra keeps its history on another day');
  p = open('2026-12-26T18:00:00-08:00', { 'workouts.log': JSON.stringify({ schema: 1, sessions: { '2026-12-21_three-leg-days_full-body': { date: '2026-12-26', programId: 'three-leg-days', dayId: 'full-body', goals: { 'bench-press': 2 }, entries: { 'bench-press': { name: 'Bench Press', muscle: 'Chest', reps: '10–12', sets: { 1: { w: 100, r: 10, at: '2026-12-26T17:00:00Z' } } } } } }, settings: {} }) }); await wait(40); A.match(p.txt(), /1 of 12 sets/); A(p.$('#c-hanging-leg-raise-2')); ok('a log from before optional exercises still opens');
  // demos
  const D = JSON.parse(file('demos/demos.json')).items, all = new Set([...JSON.parse(file('programs/index.json')).flatMap(i => JSON.parse(file(`programs/${i}.json`)).days), ...JSON.parse(file('addons/core.json')).items].flatMap(d => d.exercises).filter(x => x.kind !== 'time').flatMap(x => [x.name, ...(x.subs || [])]));
  for (const n of all) A.match(D[n]?.video || '', /^https:\/\/(musclewiki\.com\/exercise\/|www\.youtube\.com\/watch\?v=)/, n);
  const pics = new Set(Object.values(D).flatMap(d => d.pic || [])); A.deepEqual([...pics].map(p => p + '.webp').sort(), fs.readdirSync(path.join(root, 'demos')).filter(f => f.endsWith('.webp')).sort());
  p = open('2026-12-26T09:00:00-08:00'); await wait(40); p.tap('#dm-bench-press'); A.equal(p.$('#sheet img').getAttribute('src'), 'demos/bench-press.webp'); A.match(p.$('#sheet .see a').href, /musclewiki\.com\/exercise\/barbell-bench-press$/); A.match(p.$('#sheet').textContent, /Watch on MuscleWiki.*RepDB/); p.tap('#sh-x');
  p.tap('#i-bench-press'); p.$('#own').value = '"><b>Floor & press'; p.tap('#own-go'); p.tap('#sh-x'); p.tap('#dm-bench-press'); A(!p.d.querySelector('#sheet img, #sheet b')); A.equal(p.$('#sheet .see a').href, 'https://www.youtube.com/results?search_query=%22%3E%3Cb%3EFloor%20%26%20press%20exercise%20form'); p.tap('#sh-x');
  p.tap('#d-0'); A(!p.d.querySelector('[data-a=demo]')); ok(`demos: ${all.size} exercises have a video, ${pics.size} pictures all present; an exercise of your own gets a search`);
  // notes
  p = open('2026-12-26T09:00:00-08:00'); await wait(40); A(!p.d.querySelector('textarea')); p.tap('#nb-bench-press'); A.equal(p.d.activeElement.id, 'nt-bench-press'); p.type('#nt-bench-press', 'Seat 4\n<b>slow</b>'); const N = '2026-12-21_three-leg-days_full-body';
  A.equal(p.log().sessions[N].entries['bench-press'].note, 'Seat 4\n<b>slow</b>'); A.match(p.txt(), /0 of 13 sets/); p.tap('#nb-bench-press'); A(!p.d.querySelector('textarea')); A.match(p.txt(), /<b>slow<\/b>/); A(!p.d.querySelector('#view .nt b')); A.match(p.$('#nb-bench-press').textContent, /Edit note/);
  p.set('bench-press', 1, '115', '12'); p.tap('#nb-bench-press'); A.equal(p.$('#nt-bench-press').value, 'Seat 4\n<b>slow</b>'); p.type('#nt-bench-press', 'Seat 4'); p = open('2026-12-26T09:05:00-08:00', p.ls()); await wait(40); A.equal(p.$('#nt-bench-press').value, 'Seat 4'); p.tap('#nb-bench-press'); ok('note opens on tap, saves as typed, survives a reload');
  p.tap('#t-prog'); p.tap('#backup'); await wait(80); const nb = p.shared[0], u = open('2026-12-26T10:00:00-08:00'); await wait(40); u.w.__t.restore(nb); u.w.__t.render(); A.match(u.txt(), /Seat 4/); u.tap('#nb-bench-press'); u.type('#nt-bench-press', ''); u.w.__t.restore(nb); A.equal(u.log().sessions[N].entries['bench-press'].note, undefined); ok('notes are in backups; a cleared note stays cleared');
  p = open('2026-12-29T18:00:00-08:00', p.ls()); await wait(40); A.match(p.txt(), /Bench Press.*Note, Dec 26, 2026: Seat 4|Bench Press.*Note, Dec 26: Seat 4/); A.match(p.$('#nb-bench-press').textContent, /Add note/); p.tap('#i-bench-press'); A.match(p.$('#sheet').textContent, /115 × 12Seat 4/); ok('last note shows next time, and in the history');
  p = open('2026-12-27T09:00:00-08:00'); await wait(40); p.tap('#nb-stationary-bike'); p.type('#nt-stationary-bike', 'Easy'); A(!/Ride logged/.test(p.txt())); p.tap('#t-prog'); A.match(p.txt(), /0 workouts on this device/); ok('bike takes a note; a note alone is not a workout');
  // core add-ons
  p = open('2026-12-26T09:00:00-08:00'); await wait(40); const C = '2026-12-21_three-leg-days_full-body';
  p.tap('#core-open'); A.equal(p.d.querySelectorAll('#sheet .core').length, 5); A.match(p.$('#sheet').textContent, /Side Plank, 2 × 20–45 sec each side/); p.tap('#core-stability'); A.match(p.txt(), /Core: stability/); A.match(p.txt(), /0 of 13 sets/); A.equal(p.d.querySelectorAll('[id^=c-core-]').length, 6);
  p.tap('#core-off'); A(!/Core: stability/.test(p.txt())); p.tap('#core-open'); p.tap('#core-stability'); ok('add a core workout from five, or take it off again');
  p.tap('#c-core-side-plank-1'); A.match(p.txt(), /Enter the seconds/); p.type('#r-core-side-plank-1', '30'); p.tap('#c-core-side-plank-1'); let e = p.log().sessions[C].entries['core-side-plank']; A.equal(e.sets[1].w, 0); A.equal(e.sets[1].r, 30); A.equal(e.unit, 'sec'); A(e.optional); A.equal(p.$('#w-core-side-plank-1').value, ''); A(!p.d.querySelector('#core-off')); A.match(p.$('#bar').textContent, /Now: Dead Bug/);
  p.set('core-side-plank', 2, '10', '25'); A.match(p.txt(), /0 of 13 sets/); p.tap('#t-week'); A.match(p.txt(), /Obliques2 extra/); p.tap('#t-prog'); A(!/Side Plank/.test(p.txt())); ok('holds log seconds, blank is bodyweight, and the plan is untouched');
  p.tap('#backup'); await wait(80); const cb = p.shared[0], v = open('2026-12-26T10:00:00-08:00'); await wait(40); v.w.__t.restore(cb); v.w.__t.render(); A.match(v.txt(), /Core: stability/); A.equal(v.log().sessions[C].entries['core-side-plank'].unit, 'sec');
  p = open('2027-01-02T09:00:00-08:00', p.ls()); await wait(40); A(!/Core: stability/.test(p.txt())); p.tap('#core-open'); p.tap('#core-stability'); A.match(p.txt(), /Last time, Dec 26, 2026: BW × 30, 10 × 25 sec/); A.equal(p.$('#r-core-side-plank-1').value, '30'); A.equal(p.$('#w-core-side-plank-1').value, ''); ok('core is in backups, for one day only, and remembers last time');
  p = open('2026-12-27T09:00:00-08:00'); await wait(40); p.tap('#core-open'); p.tap('#core-quick'); p.tap('#c-stationary-bike-1'); A.match(p.txt(), /Ride logged/); p.set('core-reverse-crunch', 1, '', '15'); p.set('core-bicycle-crunch', 1, '', '20'); A.match(p.$('#bar').textContent, /Rest 0\.5–1 min/); p.tap('#t-week'); A.match(p.txt(), /60 min on the bike/); ok('core works on bike day too');
  // saving to GitHub
  const link = async (p, repo = 'https://github.com/me/log.git', token = 'tok') => { p.tap('#t-prog'); p.tap('#gh-open'); p.type('#gh-repo', repo); p.type('#gh-token', token); p.tap('#gh-go'); await wait(30); };
  const S1 = '2026-12-21_three-leg-days_full-body', on = () => JSON.parse(gh.text).sessions[S1].entries;
  p = open('2026-12-26T09:00:00-08:00'); await wait(40); p.set('bench-press', 1, '115', '12'); p.tap('#i-cable-curl'); p.$('#own').value = 'Curl “é”'; p.tap('#own-go'); p.tap('#t-prog'); p.tap('#gh-open');
  p.tap('#gh-no'); await link(p, 'me/log', 'bad'); A.match(p.txt(), /refused the token/); p.tap('#gh-no'); await link(p, 'me/other'); A.match(p.txt(), /cannot see me\/other/); p.tap('#gh-no');
  gh.priv = false; await link(p); A.match(p.txt(), /is public/); p.tap('#gh-no'); gh.priv = true; gh.write = false; await link(p); A.match(p.txt(), /cannot write there/); p.tap('#gh-no'); gh.write = true; A.equal(p.w.localStorage.getItem('workouts.sync'), null); A.equal(gh.text, null); ok('GitHub: bad token, wrong repo, public repo and read-only token are refused, and nothing is kept');
  await link(p); A.match(p.txt(), /Last saved to me\/log Dec 26, 9:00/); A.equal(on()['bench-press'].sets[1].w, 115); A.equal(on()['cable-curl'].name, 'Curl “é”'); A(!gh.text.includes('tok')); A(!p.w.localStorage.getItem('workouts.log').includes('tok')); p.tap('#backup'); await wait(60); A(!p.shared.at(-1).includes('tok')); ok('GitHub: connects and saves; the token is in no file');
  await wait(550); let puts = gh.puts; p.tap('#t-day'); p.set('bench-press', 2, '115', '11'); await wait(550); A.equal(gh.puts, puts); p.skip(601e3); await wait(550); A.equal(gh.puts, puts + 1); A.equal(on()['bench-press'].sets[2].r, 11); await wait(600); A.equal(gh.puts, puts + 1); ok('GitHub: saves at most every ten minutes, and only when something changed');
  gh.online = false; p.set('bench-press', 3, '115', '10'); p.skip(601e3); await wait(550); p.tap('#t-prog'); A.match(p.txt(), /Newer changes are waiting/); A.equal(p.$('#alert').textContent, ''); gh.online = true; p.skip(31e3); p.w.dispatchEvent(new p.w.Event('online')); await wait(600); A.equal(on()['bench-press'].sets[3].r, 10); ok('GitHub: offline waits, then saves when back');
  puts = gh.puts; p.tap('#t-day'); for (const [x, n] of [['barbell-back-squat', 3], ['chest-supported-row', 3], ['cable-curl', 2], ['triceps-pressdown', 2]]) for (let i = 1; i <= n; i++) p.set(x, i, '50', '12'); await wait(40); A.equal(gh.puts, puts + 1); A.equal(on()['triceps-pressdown'].sets[2].w, 50); ok('GitHub: finishing a workout saves at once');
  const two = open('2026-12-26T12:00:00-08:00'); await wait(40); await link(two); A.match(two.txt(), /1 workout on this device/); two.tap('#t-day'); two.set('dumbbell-lateral-raise', 1, '20', '15'); two.tap('#t-prog'); two.tap('#gh-now'); await wait(40);
  p.set('hanging-leg-raise', 1, '0', '12'); p.tap('#t-prog'); p.tap('#gh-now'); await wait(40); A(on()['dumbbell-lateral-raise'].sets[1] && on()['hanging-leg-raise'].sets[1]); p.tap('#t-week'); A.match(p.txt(), /plus 2 optional sets/); ok('GitHub: a new device gets the log, and two devices merge');
  gh.big = true; const lost = p.ls(); delete lost['workouts.log']; const three = open('2026-12-26T13:00:00-08:00', lost); await wait(650); A.match(three.txt(), /13 of 88 sets/); A.equal(on()['bench-press'].sets[1].w, 115); gh.big = false; ok('GitHub: if this browser loses its log, it comes back and never overwrites the copy');
  gh.token = 'new'; p.tap('#t-day'); p.tap('#more-bench-press'); p.skip(601e3); await wait(550); A.match(p.$('#alert').textContent, /not reaching GitHub.*expired/); const calls = gh.calls.length; p.skip(601e3); await wait(550); A.equal(gh.calls.length, calls); p.tap('#t-prog'); p.tap('#gh-off'); A.equal(p.w.localStorage.getItem('workouts.sync'), null); A.equal(p.$('#alert').textContent, ''); await wait(20); ok('GitHub: an expired token says so and stops trying; disconnect forgets it');
  gh.token = 'tok'; const good = gh.text; gh.text = '{"mine":1}'; p.tap('#t-prog'); await link(p); A.match(p.txt(), /not a workout log, so it was left alone/); A.equal(gh.text, '{"mine":1}'); gh.text = good; ok('GitHub: a file that is not a log is never overwritten');
  p = open('2026-12-27T09:00:00-08:00', { 'workouts.log': '{broken' }); await wait(40); A.match(p.$('#alert').textContent, /could not be read/); A.equal(p.w.localStorage.getItem('workouts.log.damaged'), '{broken'); ok('damaged log is kept aside');
  A.deepEqual(errs, []); console.log('all passed'); process.exit(0);
})().catch(e => { console.error('FAILED', e, errs); process.exit(1); });
