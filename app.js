'use strict';
/* Workouts. No build step and no dependencies.
   programs/*.json   what to do (in the repo, public)
   addons/core.json  short core workouts that can be added to any one day
   demos/demos.json  a picture and a video link per exercise name
   localStorage      what was done (on this device only), under "workouts.log":
     {schema:1,
      sessions: {"<monday>_<program>_<day>": {date, programId, dayId, dayName, unit, startedAt,
                 endedAt, reopenedAt, addon, goals: {"<exercise id>": sets},
                 entries: {"<exercise id>": {name, muscle, reps, unit, optional, note, noteAt, sets: {"1": {w, r, at}}}}}},
      settings: {program, days: {program: {day: weekday}}, usual: {program: {day: {exercise: name}}}, backupAt}}
   "workouts.sync", kept apart so that no backup ever holds the token:
     {repo, token, sha, rev, done, at, stop}
   A session belongs to a program day and a week, so opening the same workout twice in a week continues it. */

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const add = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());
const monday = s => add(s, -((parse(s).getDay() + 6) % 7));
const nice = s => parse(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(s.slice(0, 4) !== today().slice(0, 4) && { year: 'numeric' }) });
const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const clock = s => `${Math.floor(s / 60)}:${pad(s % 60)}`;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/* ---------- storage ---------- */
const LOG = 'workouts.log', UI = 'workouts.ui', SYNC = 'workouts.sync';
let sync = null; // set once a GitHub repo is connected
let programs = [], addons = [], demos = {}, log = { schema: 1, sessions: {}, settings: {} }, trouble = '';
function load() {
  let raw = null, whole = false;
  try { sync = JSON.parse(localStorage.getItem(SYNC)); } catch {}
  try {
    raw = localStorage.getItem(LOG);
    if (raw) { const l = JSON.parse(raw); log = { schema: 1, sessions: l.sessions || {}, settings: l.settings || {} }; whole = true; }
  } catch {
    if (raw) { try { localStorage.setItem(`${LOG}.damaged`, raw); } catch {} }
    trouble = raw ? 'Your saved log could not be read. A copy was kept; restore from a backup on the Program page.' : 'This browser is blocking storage, so nothing you log will be kept.';
  }
  // Without a readable log here, the copy on GitHub has to be fetched before anything is written over it.
  if (sync && !whole) { sync.sha = null; sync.rev = (sync.done || 0) + 1; }
}
const keepSync = () => { try { sync ? localStorage.setItem(SYNC, JSON.stringify(sync)) : localStorage.removeItem(SYNC); } catch {} };
const alertText = () => trouble || (sync?.stop ? `Your log is not reaching GitHub. ${sync.stop} See the Program page.` : '');
function save() {
  try { localStorage.setItem(LOG, JSON.stringify(log)); trouble = ''; if (sync) { sync.rev = (sync.rev || 0) + 1; keepSync(); } }
  catch { trouble = 'That did not save: storage on this device is full or blocked. Back up your log from the Program page.'; }
  $('#alert').textContent = alertText();
}
const fresh = () => ({ stamp: today(), tab: 'day', week: monday(today()), wd: new Date().getDay(), drafts: {}, hint: null, rest: null, live: null });
let ui = null;
try { ui = JSON.parse(localStorage.getItem(UI)); } catch {}
if (ui?.stamp !== today()) ui = fresh();
const keep = () => { try { localStorage.setItem(UI, JSON.stringify(ui)); } catch {} };

/* ---------- programs ---------- */
const MAX_SETS = 12;
const okCount = n => Number.isInteger(n) && n >= 1 && n <= MAX_SETS;
// A program as this person runs it: their weekdays and usual swaps laid over the file, and the set counts
// changed in this week's workouts. Those belong to that one workout: the next week starts from the plan again.
function mine(p) {
  const { days = {}, usual = {} } = log.settings, now = {}, core = {};
  for (const d of p.days) {
    const s = log.sessions[`${ui.week}_${p.id}_${d.id}`], a = s?.addon && addons.find(a => a.id === s.addon);
    now[d.id] = s?.goals; core[d.id] = a ? a.exercises.map(x => ({ ...x, optional: true, addon: a })) : [];
  }
  return { ...p, days: p.days.map(d => ({ ...d, weekday: days[p.id]?.[d.id] ?? d.weekday, exercises: [...d.exercises.filter(x => !x.week || x.week === ui.week), ...core[d.id]].map(x => ({
    ...x, base: x.name, name: usual[p.id]?.[d.id]?.[x.id] || x.name,
    plan: x.sets, sets: okCount(now[d.id]?.[x.id]) ? now[d.id][x.id] : x.sets,
  })) })) };
}
const weekNow = () => monday(today());
function program() {
  let p;
  if (ui.week < weekNow()) { // a past week shows the program it was logged under
    const s = Object.entries(log.sessions).filter(([k]) => k.startsWith(ui.week)).sort((a, b) => a[1].date < b[1].date ? 1 : -1)[0];
    p = s && programs.find(p => p.id === s[1].programId);
  }
  p = p || programs.find(p => p.id === log.settings.program) || programs[0];
  return p && mine(p);
}
const dayOf = (p, wd) => p.days.find(d => d.weekday === wd);
const sid = (p, d) => `${ui.week}_${p.id}_${d.id}`;
const setsOf = e => Object.entries(e?.sets || {}).filter(([, s]) => s).map(([n, s]) => [+n, s]).sort((a, b) => a[0] - b[0]);
// Optional exercises never count toward finishing a day.
const main = d => d.exercises.filter(x => !x.optional), extras = d => d.exercises.filter(x => x.optional);
const planned = d => main(d).reduce((n, x) => n + x.sets, 0);
const progress = (p, d) => { const s = log.sessions[sid(p, d)]; return main(d).reduce((n, x) => n + Math.min(x.sets, setsOf(s?.entries?.[x.id]).length), 0); };
const dayDate = wd => add(ui.week, (wd + 6) % 7);
const timed = d => main(d).every(x => x.kind === 'time');
const target = x => x.kind === 'time' ? `${x.minutes} min` : `${x.sets} × ${x.reps}${x.unit ? ` ${x.unit}` : ''}${x.perSide ? ' each side' : ''}`;
const open = (x, s) => { for (let n = 1; n <= x.sets; n++) if (!s?.entries?.[x.id]?.sets?.[n]) return true; return false; };

// Every earlier time a movement was logged or noted, in any program, newest first.
function history(name, date, skip) {
  const out = [];
  for (const [id, s] of Object.entries(log.sessions)) {
    if (id === skip || s.date > date) continue;
    for (const e of Object.values(s.entries || {})) if (e?.name === name && (setsOf(e).length || e.note)) out.push({ date: s.date, reps: e.reps, unit: e.unit, note: e.note, sets: setsOf(e) });
  }
  return out.sort((a, b) => a.date < b.date ? 1 : -1);
}
// Heavy fives say little about a set of twelve, so numbers carry over only between rep targets that share at least two reps in a row.
const range = r => { const n = String(r ?? '').match(/\d+/g)?.map(Number); return n && [n[0], n.at(-1)]; };
function alike(a, b) {
  if (a === b) return true;
  const x = range(a), y = range(b);
  return !!x && !!y && Math.min(x[1], y[1]) - Math.max(x[0], y[0]) >= 1;
}
const brief = (sets, unit) => (sets[0]?.[1].min != null ? sets.map(([, s]) => s.min + ' min').join(', ')
  : sets.map(([, s], i) => i && sets[i - 1][1].w === s.w ? s.r : `${s.w || 'BW'} × ${s.r}`).join(', ')) + (unit && sets.length ? ` ${unit}` : '');
// Last time's set, unless today's weight has already moved away from it: then carry today's weight.
function guess(x, now, last, n) {
  if (x.kind === 'time') return { min: last?.at(-1)?.[1].min ?? x.minutes };
  const at = (l, i) => l?.find(([k]) => k === i)?.[1];
  const l = at(last, n) || last?.at(-1)?.[1], lp = at(last, n - 1), prev = now.filter(([k]) => k < n).at(-1)?.[1];
  const w = prev && (!lp || prev.w !== lp.w) ? prev.w : l?.w ?? prev?.w ?? '';
  return { w: x.bodyweight && !w ? '' : w, r: l?.r ?? prev?.r ?? '' };
}

/* ---------- views ---------- */
const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l5 5L19 7"/></svg>';
function weekHead() {
  const now = weekNow();
  return `<div class="top"><button class="ic" id="wk-prev" data-a="week" data-v="-7" aria-label="Previous week">‹</button><span>${ui.week === now ? 'This week' : 'Week of ' + nice(ui.week)}</span><button class="ic" id="wk-next" data-a="week" data-v="7" aria-label="Next week" ${ui.week >= now ? 'disabled' : ''}>›</button></div>`;
}
const rows = (x, e) => Math.max(x.sets, setsOf(e).at(-1)?.[0] || 0);
function exercise(x, id, s, date) {
  const e = s?.entries?.[x.id], name = e?.name || x.name, now = setsOf(e), all = history(name, date, id), past = all.filter(h => h.sets.length), last = past.find(h => alike(h.reps, x.reps)), other = !last && past[0], noted = all.find(h => h.note), time = x.kind === 'time';
  const total = rows(x, e);
  let h = `<section class="ex"><div class="exh"><h2>${esc(name)}</h2>${time ? '' : `<button class="txt" id="dm-${esc(x.id)}" data-a="demo" data-x="${esc(x.id)}" aria-label="Demo, ${esc(name)}">Demo</button>`}<button class="txt" id="i-${esc(x.id)}" data-a="info" data-x="${esc(x.id)}" aria-label="${time ? 'History' : 'Swap or history'}, ${esc(name)}">${time ? 'History' : 'Swap'}</button></div>`;
  if (!time) {
    h += `<p>${esc(target(x))}${x.rpeEarly ? `, RPE ${esc(x.rpeEarly)}` : ''}${x.rpeLast && x.rpeLast !== x.rpeEarly ? `, last set ${esc(x.rpeLast)}` : ''}</p>`;
    h += `<p>${[x.warmup && `${x.warmup} warm-up set${x.warmup === '1' ? '' : 's'}`, x.restMin && `rest ${x.restMin} min`].filter(Boolean).map(esc).join(', ')}</p>`;
  }
  if (x.technique) h += `<p class="tech">Last set: ${esc(x.technique.toLowerCase())}</p>`;
  if (x.note) h += `<p class="tech">${esc(x.note)}</p>`;
  h += `<p>${last ? `Last time, ${esc(nice(last.date))}: ${esc(brief(last.sets, last.unit))}` : other ? `First time at ${esc(x.reps)} ${x.unit || 'reps'}. ${other.reps ? `At ${esc(other.reps)}` : 'Before'}, ${esc(nice(other.date))}: ${esc(brief(other.sets, other.unit))}` : 'First time logging this one'}</p>`;
  if (noted) h += `<p class="nt">Note, ${esc(nice(noted.date))}: ${esc(noted.note)}</p>`;
  for (let i = 1; i <= total; i++) {
    const on = now.find(([n]) => n === i)?.[1], g = guess(x, now, last?.sets, i);
    const f = (q, label, ph, mode) => {
      const key = [id, x.id, i, q].join('|'), dr = ui.drafts[key];
      return `<input id="${q}-${esc(x.id)}-${i}" data-x="${esc(x.id)}" data-n="${i}" data-q="${q}" data-k="${esc(key)}" inputmode="${mode}" autocomplete="off" maxlength="6" placeholder="${esc(ph)}" aria-label="${esc(name)}, set ${i}, ${label}" class="${!on && dr == null ? 'pre' : ''}" value="${esc(dr ?? (on ? (q === 'w' && x.bodyweight && !on.w ? '' : on[q]) : g[q]))}">`;
    };
    const ck = `<button class="ck" id="c-${esc(x.id)}-${i}" data-a="log" data-x="${esc(x.id)}" data-n="${i}" aria-pressed="${!!on}" aria-label="${on ? 'Undo' : 'Log'} ${esc(name)}, set ${i}">${TICK}</button>`;
    h += time ? `<div class="set min${on ? ' on' : ''}">${f('min', 'minutes', '60', 'numeric')}<span>min</span>${ck}</div>`
      : `<div class="set${on ? ' on' : ''}"><span>${i}</span>${f('w', x.bodyweight ? 'added weight in pounds, blank for bodyweight' : 'weight in pounds', x.bodyweight ? 'BW' : 'lb', 'decimal')}<span>×</span>${f('r', x.unit ? 'seconds' : 'reps', x.unit ? `${x.reps} ${x.unit}` : x.reps, 'numeric')}${ck}</div>`;
  }
  const writing = ui.note?.id === id && ui.note.x === x.id, nb = `<button class="txt" id="nb-${esc(x.id)}" data-a="note" data-x="${esc(x.id)}" aria-expanded="${writing}" aria-label="${writing ? 'Close' : e?.note ? 'Edit' : 'Add'} note, ${esc(name)}">${writing ? 'Done' : e?.note ? 'Edit note' : 'Add note'}</button>`;
  if (time) h += `<div class="adj">${nb}</div>`;
  else {
    const b = (act, sign, label, off) => `<button class="ic" id="${act}-${esc(x.id)}" data-a="${act}" data-x="${esc(x.id)}" aria-label="${label}, ${esc(name)}"${off ? ' disabled' : ''}>${sign}</button>`;
    h += `<div class="adj">${b('less', '−', 'Remove a set', total <= 1)}<span>${count(total, 'set')}</span>${b('more', '+', 'Add a set', total >= MAX_SETS)}${nb}</div>`;
    const q = ui.ask?.id === id && ui.ask.x === x.id && now.filter(([n]) => n > ui.ask.to);
    if (q?.length) h += `<div class="ask" role="alert"><p>${q.length > 1 ? `Sets ${q.map(([n]) => n).join(', ')} are` : `Set ${q[0][0]} is`} already logged: ${esc(brief(q, x.unit))}.</p><button class="txt" id="cut-${esc(x.id)}" data-a="cut" data-x="${esc(x.id)}">Remove anyway</button><button class="txt" id="uncut-${esc(x.id)}" data-a="uncut">Keep</button></div>`;
  }
  if (writing) h += `<textarea id="nt-${esc(x.id)}" data-note="${esc(x.id)}" rows="3" maxlength="500" placeholder="Seat height, how it felt, what to try next" aria-label="Note, ${esc(name)}">\n${esc(e?.note)}</textarea>`;
  else if (e?.note) h += `<p class="nt own-nt">${esc(e.note)}</p>`;
  if (ui.hint?.id === id && ui.hint.x === x.id) h += `<p class="hint" role="alert">${esc(ui.hint.t)}</p>`;
  return h + '</section>';
}
const begun = (s, d) => !!s && (!!s.startedAt || d.exercises.some(x => setsOf(s.entries?.[x.id]).length)); // under way
const plus = (s, d) => { const n = extras(d).reduce((n, x) => n + setsOf(s.entries?.[x.id]).length, 0); return n ? `<p class="sub">Plus ${count(n, 'optional set')}.</p>` : ''; };
// Neighbours that share a pair letter are done back to back.
const blocks = xs => xs.reduce((b, x) => { x.pair && b.at(-1)?.[0].pair === x.pair ? b.at(-1).push(x) : b.push([x]); return b; }, []);
function dayView(p) {
  const strip = WEEK.map(wd => {
    const x = dayOf(p, wd), n = x ? planned(x) : 0, k = x ? progress(p, x) : 0, nm = DAYS[wd].slice(0, 3);
    return `<button id="d-${wd}" data-a="day" data-v="${wd}" aria-pressed="${wd === ui.wd}" aria-label="${nm}, ${x ? `${esc(x.name)}, ${k} of ${count(n, 'set')} done${log.sessions[sid(p, x)]?.endedAt && k < n ? ', ended' : ''}` : 'rest'}">${nm}<b>${esc(x ? x.short || x.name.split(' ')[0] : 'Rest')}</b><i style="--p:${n ? k / n * 100 : 0}%"></i></button>`;
  }).join('');
  let h = weekHead() + `<div class="strip">${strip}</div>`;
  const d = dayOf(p, ui.wd);
  if (!d) return h + '<h1>Rest day</h1><p class="sub">Nothing planned. Pick another day above to train anyway.</p>';
  const id = sid(p, d), s = log.sessions[id], live = ui.week === weekNow(), date = s?.date || (live ? today() : dayDate(ui.wd)), n = planned(d), k = progress(p, d), t = timed(d);
  h += `<h1>${esc(d.name)}</h1><p class="sub">${[d.focus, !t && `${k} of ${count(n, 'set')}`, d.timeMin && (t ? `about ${d.timeMin} min` : `${d.timeMin} min${main(d).some(x => x.week || x.sets !== x.plan) ? ' as planned' : ''}`)].filter(Boolean).map(esc).join(', ')}</p>`;
  if (!t) h += `<div class="bar"><i style="width:${k / n * 100}%"></i></div>`;
  if (d.warmup) h += `<p class="sub">Warm up: ${esc(d.warmup)}</p>`;
  if (!t && live && !s?.startedAt && !s?.endedAt && k < n) h += '<button class="go" id="start" data-a="start">Start workout clock</button>';
  const list = xs => '<div class="list">' + blocks(xs).map(b => b.length > 1
    ? `<div class="pair"><p>Back to back: one set of each, then rest</p>${b.map(x => exercise(x, id, s, date)).join('')}</div>`
    : exercise(b[0], id, s, date)).join('') + '</div>';
  h += list(main(d));
  if (k < n && s?.endedAt) {
    const m = Math.round((Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 6e4);
    h += `<p class="done" id="ended">Workout ended: ${k} of ${count(n, 'set')}${m > 0 && m < 240 ? ` in ${count(m, 'minute')}` : ''}.</p>${plus(s, d)}${live ? '<button class="txt" id="resume" data-a="resume">Resume workout</button>' : ''}`;
  } else if (k < n && live && !t && begun(s, d)) h += '<button class="end" id="end" data-a="end">End workout</button>';
  if (k === n) {
    const sets = xs => xs.flatMap(x => setsOf(s.entries[x.id])), last = xs => Math.max(...sets(xs).map(([, v]) => Date.parse(v.at))), mins = xs => Math.round((last(xs) - Date.parse(s.startedAt)) / 6e4), good = m => m > 0 && m < 240;
    const m = mins(main(d)), more = sets(extras(d)).length, all = mins(d.exercises);
    h += `<p class="done">${t ? 'Ride logged.' : `All ${n} sets done${good(m) ? ` in ${count(m, 'minute')}` : ''}.`}</p>`;
    if (more) h += `<p class="sub">Plus ${count(more, 'optional set')}${good(all) && all > m ? `, ${count(all, 'minute')} in all` : ''}.</p>`;
    if (backupDue()) h += '<p class="sub">It has been a while since your last backup.</p><button class="txt" id="backup" data-a="backup">Back up your log</button>';
  }
  const own = extras(d).filter(x => !x.addon), core = extras(d).filter(x => x.addon);
  if (own.length) h += `<div class="opt"><h2>Optional</h2><p>The day is complete without these.</p></div>${list(own)}`;
  if (core.length) h += `<div class="opt"><div class="exh"><h2>Core: ${esc(core[0].addon.name.toLowerCase())}</h2>${core.some(x => setsOf(s.entries?.[x.id]).length || s.entries?.[x.id]?.note) ? '' : '<button class="txt" id="core-off" data-a="uncore">Remove</button>'}</div><p>Optional, ${esc(core[0].addon.timeMin)} min.</p></div>${list(core)}`;
  else if (addons.length) h += '<div class="opt"><button class="txt" id="core-open" data-a="cores">Add a core workout</button></div>';
  return h;
}
const GROUPS = [['Upper body', ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps']], ['Legs', ['Quads', 'Hamstrings and glutes', 'Inner thighs', 'Calves']], ['Core', ['Abs', 'Obliques']]];
function weekView(p) {
  const plan = {}, did = {}; let sum = 0, total = 0, more = 0, ride = 0;
  for (const d of p.days) for (const x of main(d)) if (x.muscle) { plan[x.muscle] = (plan[x.muscle] || 0) + x.sets; total += x.sets; }
  for (const [k, s] of Object.entries(log.sessions)) if (k.startsWith(ui.week)) for (const e of Object.values(s.entries || {})) {
    const l = setsOf(e);
    if (e?.muscle) { did[e.muscle] = (did[e.muscle] || 0) + l.length; e.optional ? more += l.length : sum += l.length; } else ride += l.reduce((n, [, x]) => n + (x.min || 0), 0);
  }
  const known = GROUPS.flatMap(g => g[1]), other = [...new Set([...Object.keys(plan), ...Object.keys(did)])].filter(m => !known.includes(m));
  const max = Math.max(1, ...Object.values(plan), ...Object.values(did)), of = (o, ms) => ms.reduce((n, m) => n + (o[m] || 0), 0), done = (x, y) => y ? `${x} of ${y}` : `${x} extra`;
  return weekHead() + `<h1>${sum} of ${count(total, 'set')}</h1><p class="sub">${esc(p.name)}${more ? `, plus ${count(more, 'optional set')}` : ''}${ride ? `, plus ${ride} min on the bike` : ''}</p>` +
    [...GROUPS, ['Other', other]].map(([g, ms]) => {
      ms = ms.filter(m => plan[m] || did[m]);
      return ms.length ? `<section class="grp"><h2><span>${esc(g)}</span><span>${done(of(did, ms), of(plan, ms))}</span></h2>` + ms.map(m => {
        const x = did[m] || 0, y = plan[m] || 0, w = Math.max(x, y);
        return `<div class="m"><span>${esc(m)}</span><div class="bar"><div class="pl" style="width:${w / max * 100}%"><i style="width:${x / w * 100}%"></i></div></div><span>${done(x, y)}</span></div>`;
      }).join('') + '</section>' : '';
    }).join('') +
    '<p class="note">Working sets only, each counted once under its main muscle. Shrugs count as back, face pulls and reverse flies as shoulders. Optional sets count for a muscle once you log them.</p>';
}
const backupDue = () => { const b = log.settings.backupAt; if (sync && !sync.stop) return false; return Object.keys(log.sessions).length > 5 && (!b || Date.now() - Date.parse(b) > 30 * 864e5); };
let kept = null; // whether the browser has promised not to clear this log by itself
function progView() {
  ui.week = weekNow();
  const p = program(), n = Object.values(log.sessions).filter(s => Object.values(s.entries || {}).some(e => setsOf(e).length)).length, b = log.settings.backupAt;
  return `<h1>${esc(p.name)}</h1><p class="sub">Pick a different day for any workout, and it trades places with what was there.</p>` +
    '<div class="list">' + WEEK.map(w => dayOf(p, w)).filter(Boolean).map(d => `<section class="day"><div class="dayh"><h2>${esc(d.name)}</h2><select id="w-${esc(d.id)}" data-d="${esc(d.id)}" aria-label="Day for ${esc(d.name)}">${WEEK.map(w => `<option value="${w}"${w === d.weekday ? ' selected' : ''}>${DAYS[w]}</option>`).join('')}</select></div><ul>${d.exercises.filter(x => !x.addon).map(x => `<li><span>${esc(x.name)}</span><span>${esc(target(x))}${x.optional ? ', optional' : ''}</span></li>`).join('')}</ul></section>`).join('') + '</div>' +
    (programs.length > 1 ? '<section class="grp"><h2>Switch program</h2>' + programs.map(q => `<button class="pick" id="p-${esc(q.id)}" data-a="prog" data-v="${esc(q.id)}" aria-pressed="${q.id === p.id}">${esc(q.name)}</button>`).join('') + '<p class="note">Last time’s numbers follow the exercise and its rep range, so they carry over between programs.</p></section>' : '') +
    `<section class="grp"><h2>Your log</h2><p>${count(n, 'workout')} on this device.</p>${syncView()}<p class="sub">${b ? `Last backup ${esc(nice(iso(new Date(b))))}.` : 'No backup yet.'}</p>${kept === false ? '<p class="sub">This browser may clear the log by itself, so back it up often.</p>' : ''}
    <div class="act"><button class="txt" id="backup" data-a="backup">Back up to a file</button><button class="txt" id="restore" data-a="restore">Restore from a file</button></div><p class="sub" id="said" role="status">${esc(said)}</p></section>`;
}
let form = null; // the connect form, while it is open
function syncView() {
  if (form) return `<div class="ghf"><p>Use a private repo, and a fine-grained token limited to it with Contents set to read and write. The token stays on this device.</p>
    <label for="gh-repo">Repo</label><input id="gh-repo" value="${esc(form.repo)}" placeholder="owner/repo" autocomplete="off" autocapitalize="off" spellcheck="false">
    <label for="gh-token">Token</label><input id="gh-token" type="password" value="${esc(form.token)}" autocomplete="off" autocapitalize="off" spellcheck="false">
    ${form.said ? `<p class="hint" role="alert">${esc(form.said)}</p>` : ''}<div class="act"><button class="txt" id="gh-go" data-a="connect"${busy ? ' disabled' : ''}>${busy ? 'Connecting…' : 'Connect'}</button><button class="txt" id="gh-no" data-a="unform">Cancel</button></div></div>`;
  if (!sync) return '<button class="txt" id="gh-open" data-a="form">Save to a private GitHub repo</button>';
  const when = sync.at ? new Date(sync.at) : null, time = when && `${nice(iso(when))}, ${when.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
  return `<p class="sub">${sync.stop ? `<span class="hint">${esc(sync.stop)}</span> ` : ''}${time ? `Last saved to ${esc(sync.repo)} ${esc(time)}.` : `Not saved to ${esc(sync.repo)} yet.`}${sync.rev !== sync.done && !sync.stop ? ' Newer changes are waiting.' : ''}</p>
    <div class="act"><button class="txt" id="gh-now" data-a="saveNow"${busy ? ' disabled' : ''}>${busy ? 'Saving…' : 'Save now'}</button><button class="txt" id="gh-off" data-a="disconnect">Disconnect</button></div>`;
}
let dirty = false, said = '';
function render() {
  const a = document.activeElement, id = a?.id, back = a?.tagName === 'BUTTON' && $('#view').contains(a), p = program();
  dirty = false;
  for (const t of ['day', 'week', 'prog']) { const b = $('#t-' + t); t === ui.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); }
  $('#alert').textContent = alertText();
  if (p) $('#view').innerHTML = ui.tab === 'week' ? weekView(p) : ui.tab === 'prog' ? progView() : dayView(p);
  if (back && id) document.getElementById(id)?.focus({ preventScroll: true });
  keep(); tick();
}
const typing = () => document.activeElement?.matches?.('#view input, #view textarea');
addEventListener('focusout', () => setTimeout(() => { if (dirty && !typing()) render(); }, 400));

/* ---------- swap and history sheet ---------- */
function ctx(xid) {
  const p = program(), d = dayOf(p, ui.wd), x = d.exercises.find(x => x.id === xid), id = sid(p, d), s = log.sessions[id];
  return { p, d, x, id, s, e: s?.entries?.[xid] };
}
function sheet(xid) {
  const { x, e } = ctx(xid), name = e?.name || x.name, past = history(name, today()).slice(0, 12), opts = [...new Set([x.base, ...(x.subs || []), x.name, name])];
  $('#sheet').innerHTML = `<div class="exh"><h2>${esc(name)}</h2><button class="txt" id="sh-x" data-a="close">Close</button></div>` +
    (x.kind === 'time' ? '' : `<h3>Do this today</h3>${opts.map((n, i) => `<button class="pick" id="s-${i}" data-a="swap" data-x="${esc(xid)}" data-v="${esc(n)}" aria-pressed="${n === name}">${esc(n)}</button>`).join('')}
      <div class="own"><input id="own" aria-label="Another exercise" placeholder="Another exercise" maxlength="40" autocomplete="off"><button class="txt" id="own-go" data-a="own" data-x="${esc(xid)}">Use</button></div>` +
      (name !== x.name ? `<button class="txt" id="usual" data-a="usual" data-x="${esc(xid)}" data-v="${esc(name)}">Make ${esc(name)} the usual here</button>` : '')) +
    '<h3>History</h3>' + (past.length ? past.map(r => `<div class="row"><span>${esc(nice(r.date))}${r.reps ? `, for ${esc(r.reps)}` : ''}</span><span>${esc(brief(r.sets, r.unit))}</span>${r.note ? `<p class="nt">${esc(r.note)}</p>` : ''}</div>`).join('') : '<p class="sub">Nothing logged yet.</p>');
  if (!$('#sheet').open) $('#sheet').showModal();
}

// How a movement looks: two positions taking turns, and a video elsewhere. One with no link of its own gets a search.
const picture = d => `demos/${d.pic}.webp`;
function demoSheet(xid) {
  const { x, e } = ctx(xid), name = e?.name || x.name, d = Object.hasOwn(demos, name) ? demos[name] : {}, own = /^https:\/\//.test(d.video);
  const url = own ? d.video : `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} exercise form`)}`, away = (u, t) => `<a class="txt" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`;
  $('#sheet').innerHTML = `<div class="exh"><h2>${esc(name)}</h2><button class="txt" id="sh-x" data-a="close">Close</button></div>` +
    (d.pic ? `<div class="demo${d.still ? ' still' : ''}"><img src="${esc(picture(d))}" alt="${esc(name)}, ${d.still ? 'the position to hold' : 'start and finish positions'}"></div>` : '') +
    `<p class="see">${away(url, !own ? 'Search YouTube' : url.includes('youtube.com/') ? 'Watch on YouTube' : 'Watch on MuscleWiki')}</p>` +
    (d.pic ? `<p class="by">Exercise data by <a href="https://repdb.co" target="_blank" rel="noopener noreferrer">RepDB (repdb.co)</a></p>` : '');
  $('#sheet').showModal();
}

// Core workouts are picked for one day at a time.
function coreSheet() {
  $('#sheet').innerHTML = '<div class="exh"><h2>Add a core workout</h2><button class="txt" id="sh-x" data-a="close">Close</button></div><p class="sub">For this day only.</p>' +
    addons.map(a => `<button class="core" id="core-${esc(a.id)}" data-a="core" data-v="${esc(a.id)}"><b>${esc(a.name)}</b><span>${esc(a.timeMin)} min. ${esc(a.needs)}.</span>${a.exercises.map(x => `<span>${esc(x.name)}, ${esc(target(x))}</span>`).join('')}</button>`).join('');
  $('#sheet').showModal();
}

/* ---------- logging ---------- */
function session(c) {
  return log.sessions[c.id] ||= { date: ui.week === weekNow() ? today() : dayDate(ui.wd), programId: c.p.id, dayId: c.d.id, dayName: c.d.name, unit: 'lb', goals: Object.fromEntries(c.d.exercises.filter(x => x.kind !== 'time').map(x => [x.id, x.sets])), entries: {} };
}
function entry(c) { return session(c).entries[c.x.id] ||= { name: c.x.name, muscle: c.x.muscle || '', ...(c.x.reps && { reps: c.x.reps }), ...(c.x.unit && { unit: c.x.unit }), ...(c.x.optional && { optional: true }), sets: {} }; }
function begin(c) {
  const s = session(c);
  if (ui.week !== weekNow() || s.startedAt || s.endedAt || timed(c.d)) return;
  s.startedAt = new Date().toISOString(); ui.live = c.id;
}
const field = (q, x, n) => document.getElementById(`${q}-${x}-${n}`);
function read(x, n) {
  const v = q => field(q, x.id, n).value.trim().replace(',', '.'), whole = t => /^\d{1,3}$/.test(t) && +t > 0;
  if (x.kind === 'time') return whole(v('min')) ? { min: +v('min') } : { bad: 'min', t: 'Enter the minutes.' };
  const w = x.bodyweight && !v('w') ? '0' : v('w');
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(w)) return { bad: 'w', t: 'Enter a weight, or 0 for bodyweight.' };
  return whole(v('r')) ? { w: +w, r: +v('r') } : { bad: 'r', t: x.unit ? 'Enter the seconds.' : 'Enter the reps.' };
}
const keys = (c, n) => ['w', 'r', 'min'].map(q => [c.id, c.x.id, n, q].join('|'));
const clearDraft = (c, n) => keys(c, n).forEach(k => delete ui.drafts[k]);
let edited = {};
// New numbers in a set that is already logged correct it. Saves without redrawing, since a tap may be under way.
function correct(xid, n) {
  const c = ctx(xid), on = c.e?.sets?.[n], v = on && read(c.x, n);
  if (!on) return false;
  dirty = true;
  if (v.bad) { ui.hint = { id: c.id, x: xid, t: v.t }; return true; }
  clearDraft(c, n); ui.hint = null; edited = { key: c.id + xid + n, at: Date.now() };
  c.e.sets[n] = { ...v, at: on.at }; save(); keep();
  return true;
}
function logSet(xid, n) {
  const c = ctx(xid), on = c.e?.sets?.[n];
  ui.ask = null;
  // A tap on a logged set whose numbers were just edited confirms the edit; it does not undo the set.
  if (on && (edited.key === c.id + xid + n && Date.now() - edited.at < 700 || keys(c, n).some(k => ui.drafts[k] != null))) {
    correct(xid, n); if (typing()) document.activeElement.blur();
    return render();
  }
  if (typing()) document.activeElement.blur();
  ui.hint = null;
  if (on) { // undo, but keep the numbers in the fields
    for (const q in on) if (q !== 'at') ui.drafts[[c.id, xid, n, q].join('|')] = String(on[q]);
    delete c.e.sets[n]; ui.rest = null; save();
    return render();
  }
  const v = read(c.x, n);
  if (v.bad) { ui.hint = { id: c.id, x: xid, t: v.t }; render(); field(v.bad, xid, n).focus(); return; }
  clearDraft(c, n); begin(c);
  entry(c).sets[n] = { ...v, at: new Date().toISOString() };
  save();
  if (log.sessions[c.id].endedAt) { ui.rest = null; push(); } // a set added after the end is kept, with no timers
  else if (ui.week === weekNow() && (!timed(c.d) || c.x.optional)) {
    const pair = c.x.pair && blocks(c.d.exercises).find(b => b.includes(c.x)), free = x => n <= x.sets && !log.sessions[c.id].entries[x.id]?.sets?.[n];
    const next = pair && pair.find(free), all = progress(c.p, c.d) >= planned(c.d);
    ui.rest = all ? null : next ? { at: Date.now(), next: log.sessions[c.id].entries[next.id]?.name || next.name } : c.x.restMin ? { at: Date.now(), min: c.x.restMin } : null;
    if (all) { ui.live = null; push(); }
    // An extra after the day is done brings the rest timer back, with the clock beside it only while resting.
    if (all && c.x.optional && extras(c.d).some(x => open(x, log.sessions[c.id]))) ui.rest = { at: Date.now(), min: c.x.restMin, extra: c.id };
  }
  render();
}

/* ---------- ending early ---------- */
// Sets left undone stay unlogged. Pressed hours later, the workout ended with its last set.
function end(id) {
  const s = log.sessions[id], last = Math.max(0, ...Object.values(s.entries).flatMap(e => setsOf(e).map(([, v]) => Date.parse(v.at) || 0))), now = Date.now();
  s.endedAt = new Date(last && now - (Date.parse(s.startedAt) || last) > 4 * 36e5 ? last : now).toISOString(); delete s.reopenedAt;
  ui.rest = ui.ask = ui.hint = null; if (ui.live === id) ui.live = null;
  save(); push(); render(); $('#ended')?.scrollIntoView?.({ block: 'center' });
}

/* ---------- how many sets ---------- */
// For this workout only.
function setCount(c, n) {
  const e = c.e;
  for (const [k] of setsOf(e)) if (k > n) delete e.sets[k];
  for (let k = n + 1; k <= MAX_SETS + 1; k++) clearDraft(c, k);
  const s = session(c);
  (s.goals ||= Object.fromEntries(c.d.exercises.map(x => [x.id, x.sets])))[c.x.id] = n;
  ui.ask = null; ui.hint = null; save();
  if (!c.x.optional && ui.week === weekNow() && c.s?.startedAt && !c.s.endedAt && c.s.date === today()) { // the clock follows whether anything is left to do
    const p = program(), d = p.days.find(d => d.id === c.d.id);
    if (progress(p, d) >= planned(d)) { ui.live = null; ui.rest = null; } else if (!ui.live) ui.live = c.id;
  }
  render();
}
// Going down to n sets asks first when that would drop sets that are already logged.
function fewer(xid, n) {
  const c = ctx(xid);
  if (typing()) document.activeElement.blur();
  if (!setsOf(c.e).some(([k]) => k > n)) return setCount(c, n);
  ui.ask = { id: c.id, x: xid, to: n }; render();
}

/* ---------- notes ---------- */
// Saved as it is typed. The time stays when a note is cleared, so that merging does not bring it back.
function jot(xid, text) {
  const c = ctx(xid), e = entry(c);
  if (text.trim()) e.note = text; else delete e.note;
  e.noteAt = new Date().toISOString(); save();
}

/* ---------- the bar: rest since the last set, and the workout clock ----------
   Both count from saved times, so they are right after the phone sleeps. */
function tick() {
  if (sync && !sync.stop && sync.rev !== sync.done && Date.now() - tried > 10 * 6e4) push();
  if (log.sessions[ui.live]?.endedAt) ui.live = null; // ended on another device
  const r = ui.rest, at = ui.live || r?.extra, start = Date.parse(log.sessions[at]?.startedAt), run = start ? Math.floor((Date.now() - start) / 1000) : -1, bar = $('#bar');
  if (run > 4 * 3600) { ui.live = null; ui.rest = null; return keep(); }
  const s = r ? Math.floor((Date.now() - r.at) / 1000) : -1, resting = r && s < (r.extra ? 300 : 900), lo = parseFloat(r?.min) * 60, limit = programs.find(p => at?.includes(`_${p.id}_`))?.targetMin;
  if (r && !resting) { ui.rest = null; keep(); }
  bar.hidden = !resting && (run < 0 || !ui.live);
  if (bar.hidden) return awake(false);
  $('#bar-t').textContent = !resting || r.next ? '' : clock(s);
  $('#bar-l').textContent = !resting ? 'Workout clock' : r.next ? `Now: ${r.next}` : s < lo ? `Rest ${r.min} min` : 'Ready for the next set';
  $('#bar-c').textContent = run < 0 ? '' : limit ? `${Math.floor(run / 60)} of ${limit} min` : `${Math.floor(run / 60)} min`;
  bar.firstElementChild.style.width = !resting || r.next ? 0 : Math.min(100, s / lo * 100) + '%';
  const stop = $('#bar-end'); if (stop) stop.hidden = !ui.live || !!resting; // the page may be an older copy than this script
  $('#bar-x').setAttribute('aria-label', resting ? 'Stop rest timer' : 'Hide workout clock');
  awake(resting && s < 300);
}
// Keeps the screen on while resting, for up to five minutes.
let lock = null, asking = false;
async function awake(want) {
  if (!want) { lock?.release().catch(() => {}); lock = null; return; }
  if (lock && !lock.released || asking || document.hidden || !navigator.wakeLock) return;
  asking = true;
  try { lock = await navigator.wakeLock.request('screen'); } catch {}
  setTimeout(() => { asking = false; }, 5000);
}
setInterval(tick, 500);

/* ---------- backup ---------- */
async function backup() {
  const at = new Date().toISOString(), name = `workouts-${today()}.json`;
  const file = new File([JSON.stringify({ ...log, exportedAt: at, settings: { ...log.settings, backupAt: at } }, null, 1)], name, { type: 'application/json' });
  const phone = matchMedia('(pointer: coarse)').matches;
  try {
    if (phone && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); }
    log.settings.backupAt = at; save(); said = `Backed up as ${name}.`;
  } catch (e) { said = e?.name === 'AbortError' ? 'Backup cancelled.' : 'That backup did not go through. Try again.'; }
  render();
}
const okSet = s => s && Number.isFinite(Date.parse(s.at)) && (Number.isFinite(s.min) || Number.isFinite(s.w) && Number.isFinite(s.r));
const turned = s => Math.max(Date.parse(s.endedAt) || 0, Date.parse(s.reopenedAt) || 0); // when it was last ended or resumed
// Adds what is in the file to the log here. Where both have a set, the later one wins; nothing here is removed.
// Answers how many workouts gained something, or null when the text is not a workout log.
function absorb(text) {
  let f; try { f = JSON.parse(text); } catch {}
  if (f?.schema !== 1 || !f.sessions || typeof f.sessions !== 'object') return null;
  let n = 0;
  for (const [id, s] of Object.entries(f.sessions)) {
    if (!/^\d{4}-\d\d-\d\d_[\w-]+_[\w-]+$/.test(id) || !/^\d{4}-\d\d-\d\d$/.test(s?.date)) continue;
    const here = log.sessions[id] ||= { ...s, entries: {} }; let got = 0;
    if (!here.addon && s.addon) here.addon = String(s.addon);
    if (!here.goals && s.goals) here.goals = s.goals;
    if (!here.startedAt && s.startedAt) here.startedAt = s.startedAt;
    if (turned(s) > turned(here)) { for (const k of ['endedAt', 'reopenedAt']) Date.parse(s[k]) ? here[k] = s[k] : delete here[k]; got = 1; }
    for (const [x, e] of Object.entries(s.entries || {})) {
      if (!/^[\w-]+$/.test(x) || !e) continue;
      const own = () => here.entries[x] ||= { name: String(e.name), muscle: String(e.muscle || ''), ...(e.reps && { reps: String(e.reps) }), ...(e.unit && { unit: String(e.unit) }), ...(e.optional && { optional: true }), sets: {} };
      for (const [k, v] of Object.entries(e.sets || {})) {
        if (!okCount(+k) || !okSet(v)) continue;
        const old = here.entries[x]?.sets[k];
        if (!old || Date.parse(v.at) > Date.parse(old.at)) { own().sets[k] = v; got = 1; }
      }
      if (Date.parse(e.noteAt) > (Date.parse(here.entries[x]?.noteAt) || 0)) {
        const o = own(); o.noteAt = e.noteAt; got = 1;
        if (typeof e.note === 'string') o.note = e.note.slice(0, 500); else delete o.note;
      }
    }
    n += got;
  }
  const under = (a, b) => { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' ? under(o[k], b[k]) : b[k]; return o; };
  log.settings = under(f.settings || {}, log.settings); // what is set here wins
  save();
  return n;
}
function restore(text) {
  const n = absorb(text);
  return n === null ? 'That file is not a workout backup. Nothing changed.' : n ? `Restored ${count(n, 'workout')}.` : 'Everything in that file was already here.';
}

/* ---------- saving to a private GitHub repo ----------
   One file, log.json, written with GitHub's contents API: at the end of a workout, every ten minutes
   while there are changes, and when the app is opened or back online. Git keeps the older versions. */
const FILE = 'log.json';
let busy = false, tried = 0;
const api = (path, o = {}, c = sync) => fetch(`https://api.github.com/repos/${c.repo}${path}`, { cache: 'no-store', ...o, headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json', ...o.headers } });
const encode = t => { const b = new TextEncoder().encode(t); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const decode = t => new TextDecoder().decode(Uint8Array.from(atob(t.replace(/\s/g, '')), c => c.charCodeAt(0)));
// One workout to a line, so that a commit shows what changed.
const lines = () => `{"schema":1,\n"settings":${JSON.stringify(log.settings)},\n"sessions":{\n${Object.keys(log.sessions).sort().map(k => `${JSON.stringify(k)}:${JSON.stringify(log.sessions[k])}`).join(',\n')}\n}}\n`;
class Stop extends Error {} // needs the person; anything else is tried again later
function refuse(r, c) {
  if (r.status === 401) throw new Stop('GitHub refused the token. It may have expired.');
  if (r.status === 403 && r.headers.get('x-ratelimit-remaining') !== '0' && !r.headers.get('retry-after')) throw new Stop('The token cannot write there. Set its Contents permission to read and write.');
  if (r.status === 404) throw new Stop(`The token cannot see ${c.repo}.`);
  throw new Error(`GitHub answered ${r.status}`);
}
// Takes in what is on GitHub, and answers the version it read, or null when there is no file yet.
async function pull(c) {
  const r = await api(`/contents/${FILE}`, {}, c);
  if (r.status === 404) return null;
  if (!r.ok) refuse(r, c);
  const d = await r.json();
  let text;
  if (d.encoding === 'base64') text = decode(d.content);
  else { const raw = await api(`/contents/${FILE}`, { headers: { Accept: 'application/vnd.github.raw+json' } }, c); if (!raw.ok) refuse(raw, c); text = await raw.text(); }
  if (absorb(text) === null) throw new Stop(`${FILE} in ${c.repo} is not a workout log, so it was left alone.`);
  return d.sha;
}
async function send(c) {
  for (let go = 0; go < 3; go++) {
    if (!c.sha) c.sha = await pull(c);
    const rev = c.rev || 0, text = lines();
    const r = await api(`/contents/${FILE}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: `Workout log, ${today()}`, content: encode(text), ...(c.sha && { sha: c.sha }) }) }, c);
    if (r.ok) { c.sha = (await r.json()).content.sha; c.done = rev; c.at = new Date().toISOString(); c.stop = ''; return text; }
    if (r.status !== 409 && r.status !== 422) refuse(r, c);
    c.sha = null; // another device wrote first: take its changes in, then try again
  }
  throw new Error('The file kept changing');
}
const redraw = () => { if (typing()) dirty = true; else render(); };
async function push() {
  const c = sync;
  if (!c || busy) return;
  busy = true; tried = Date.now();
  try { await send(c); } catch (e) { if (e instanceof Stop) c.stop = e.message; }
  busy = false;
  if (sync === c) keepSync(); // not if it was disconnected meanwhile
  redraw();
}
async function connect() {
  const repo = form.repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''), c = { repo, token: form.token.trim(), sha: null, rev: 1, done: 0 };
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !c.token) { form.said = 'Fill in the repo as owner/repo, and the token.'; return render(); }
  if (busy) return;
  busy = true; form.said = ''; render();
  try {
    const r = await api('', {}, c);
    if (!r.ok) refuse(r, c);
    if (!(await r.json()).private) throw new Stop(`${repo} is public. Make it private first, or pick another.`);
    const sent = await send(c);
    if (lines() !== sent) c.rev++; // something was logged meanwhile
    sync = c; keepSync(); form = null; tried = Date.now();
  } catch (e) { if (form) form.said = e instanceof Stop ? e.message : 'Could not reach GitHub. Check the connection and try again.'; }
  busy = false; redraw();
}

/* ---------- actions ---------- */
const acts = {
  tab(b) { ui.tab = b.dataset.v; ui.hint = ui.ask = null; said = ''; form = null; render(); scrollTo(0, 0); },
  day(b) { ui.wd = +b.dataset.v; ui.hint = ui.ask = null; render(); },
  week(b) { ui.week = add(ui.week, +b.dataset.v); if (ui.week > weekNow()) ui.week = weekNow(); render(); },
  start() { const p = program(); begin({ p, d: dayOf(p, ui.wd), id: sid(p, dayOf(p, ui.wd)) }); save(); render(); },
  log(b) { logSet(b.dataset.x, +b.dataset.n); },
  end() { const p = program(); if (typing()) document.activeElement.blur(); end(sid(p, dayOf(p, ui.wd))); },
  endLive() { // from the bar, which may belong to another day than the one on screen
    const id = ui.live, s = log.sessions[id]; if (!s) return;
    if (typing()) document.activeElement.blur();
    if (s.programId === program()?.id) { ui.tab = 'day'; ui.week = weekNow(); ui.wd = program().days.find(d => d.id === s.dayId)?.weekday ?? ui.wd; }
    end(id);
  },
  resume() {
    const p = program(), id = sid(p, dayOf(p, ui.wd)), s = log.sessions[id];
    delete s.endedAt; s.reopenedAt = new Date().toISOString();
    if (s.startedAt && s.date === today()) ui.live = id;
    save(); render();
  },
  info(b) { sheet(b.dataset.x); },
  demo(b) { demoSheet(b.dataset.x); },
  close() { $('#sheet').close(); },
  swap(b) {
    const c = ctx(b.dataset.x), v = b.dataset.v;
    if ((c.e?.name || c.x.name) !== v) { for (let n = 1; n < 20; n++) clearDraft(c, n); entry(c).name = v; save(); render(); }
    sheet(b.dataset.x);
  },
  own(b) { const v = $('#own').value.trim(); if (v) acts.swap({ dataset: { x: b.dataset.x, v } }); },
  usual(b) {
    const c = ctx(b.dataset.x), u = log.settings.usual ||= {}, d = (u[c.p.id] ||= {})[c.d.id] ||= {};
    if (b.dataset.v === c.x.base) delete d[c.x.id]; else d[c.x.id] = b.dataset.v;
    save(); render(); $('#sheet').close();
  },
  more(b) { const c = ctx(b.dataset.x); setCount(c, Math.min(MAX_SETS, rows(c.x, c.e) + 1)); },
  less(b) { const c = ctx(b.dataset.x); fewer(b.dataset.x, Math.max(1, Math.min(c.x.sets, rows(c.x, c.e) - 1))); },
  cut(b) { const c = ctx(b.dataset.x); if (ui.ask?.id === c.id) setCount(c, ui.ask.to); },
  uncut() { ui.ask = null; render(); },
  cores: coreSheet,
  core(b) { const p = program(), d = dayOf(p, ui.wd); session({ p, d, id: sid(p, d) }).addon = b.dataset.v; save(); $('#sheet').close(); render(); },
  uncore() { const p = program(), s = log.sessions[sid(p, dayOf(p, ui.wd))]; delete s.addon; save(); render(); },
  note(b) {
    const x = b.dataset.x, { id } = ctx(x), shut = ui.note?.id === id && ui.note.x === x;
    ui.note = shut ? null : { id, x }; render();
    if (!shut) { const t = $(`#nt-${x}`); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
  },
  prog(b) { log.settings.program = b.dataset.v; save(); render(); },
  closeBar() { if (ui.rest) ui.rest = null; else ui.live = null; keep(); tick(); },
  hideInstall() { ui.noInstall = true; try { localStorage.setItem('workouts.noinstall', '1'); } catch {} $('#install').hidden = true; },
  backup, restore() { $('#file').click(); },
  form() { form = { repo: /\.github\.io$/.test(location.hostname) ? `${location.hostname.split('.')[0]}/workout-log` : '', token: '', said: '' }; render(); },
  unform() { form = null; render(); },
  connect,
  saveNow() { if (sync) sync.stop = ''; push(); render(); },
  disconnect() { sync = null; keepSync(); render(); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (b) acts[b.dataset.a](b); else if (e.target === $('#sheet')) $('#sheet').close();
});
document.addEventListener('input', e => { const i = e.target; if (i.dataset.note) return jot(i.dataset.note, i.value); if (form && i.id === 'gh-repo') form.repo = i.value; if (form && i.id === 'gh-token') form.token = i.value; if (i.dataset.k) { ui.drafts[i.dataset.k] = i.value; i.classList.remove('pre'); keep(); } });
document.addEventListener('focusin', e => { if (e.target.dataset?.k) setTimeout(() => { try { e.target.select(); } catch {} }, 0); });
document.addEventListener('keydown', e => {
  const i = e.target; if (e.key !== 'Enter') return;
  if (i.id === 'gh-token') return acts.connect();
  if (i.id === 'own') return $('#own-go').click();
  if (i.dataset?.k) { const n = i.dataset.q === 'w' && field('r', i.dataset.x, i.dataset.n); if (n) n.focus(); else i.blur(); }
});
document.addEventListener('change', async e => {
  const i = e.target;
  if (i.dataset.k) return correct(i.dataset.x, +i.dataset.n);
  if (i.dataset.d) { // move a workout to another weekday
    const p = program(), d = p.days.find(d => d.id === i.dataset.d), there = dayOf(p, +i.value), m = (log.settings.days ||= {})[p.id] ||= {};
    if (there) m[there.id] = d.weekday; m[d.id] = +i.value;
    save(); return render();
  }
  if (i.id === 'file' && i.files[0]) { said = restore(await i.files[0].text()); i.value = ''; render(); }
});
addEventListener('storage', e => { if (e.key === LOG || e.key === SYNC) { load(); if (typing()) dirty = true; else render(); } }); // another tab saved
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (ui.stamp !== today()) { ui = fresh(); render(); } retry(); tick(); });
const retry = () => { if (sync && Date.now() - tried > 3e4) tried = 0; }; // the next tick saves if anything waits
addEventListener('online', retry);

/* ---------- start ---------- */
(async () => {
  load();
  let hid = false; try { hid = localStorage.getItem('workouts.noinstall'); } catch {}
  $('#install').hidden = navigator.standalone !== false || !!hid; // only iPhone and iPad browsers have this property
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(r => r.active.postMessage('demos')).catch(() => {});
  try {
    const get = async u => { const r = await fetch(u); if (!r.ok) throw r.status; return r.json(); };
    programs = await Promise.all((await get('programs/index.json')).map(id => get(`programs/${id}.json`)));
  } catch { $('#view').innerHTML = '<h1>No program loaded</h1><p class="sub">Open this once with a connection, and it will work offline after that.</p>'; return; }
  try { addons = (await (await fetch('addons/core.json')).json()).items; } catch {} // the day works without them
  try { demos = (await (await fetch('demos/demos.json')).json()).items; } catch {}
  render();
  try { kept = await navigator.storage?.persisted?.() || await navigator.storage?.persist?.() || false; } catch {}
  if (ui.tab === 'prog') render();
})();
