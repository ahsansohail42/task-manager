'use strict';
const $ = id => document.getElementById(id);
const TKEY = 'mytasks.tasks', CKEY = 'mytasks.cloud';
const PRIO = [['red', 'Important'], ['green', 'Less important'], ['yellow', 'Least']];
const FIELDS = ['id', 'kind', 'title', 'priority', 'by', 'to', 'due', 'follow', 'note', 'done', 'doneOn', 'doneAt', 'created', 'updated', 'deleted'];

/* ---------- dates (always the computer's local day) ---------- */
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = () => iso(new Date());
const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const plus = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
const diff = (a, b) => Math.round((toDate(a) - toDate(b)) / 864e5);
const nice = (s, o) => toDate(s).toLocaleDateString('en-GB', o || { weekday: 'short', day: 'numeric', month: 'short' });
const rel = s => { const n = diff(s, today()); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : nice(s); };
const isDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s);

/* ---------- data ---------- */
function clean(t) {
  if (!t || typeof t !== 'object' || typeof t.id !== 'string') return null;
  const s = v => typeof v === 'string' ? v : '', n = v => Number.isFinite(v) ? v : 0, d = v => isDate(v) ? v : '';
  return { id: t.id, kind: t.kind === 'client' ? 'client' : 'task', title: s(t.title), priority: PRIO.some(p => p[0] === t.priority) ? t.priority : 'green', by: s(t.by), to: s(t.to),
    due: d(t.due), follow: d(t.follow), note: s(t.note), done: !!t.done, doneOn: d(t.doneOn), doneAt: n(t.doneAt),
    created: n(t.created), updated: n(t.updated), deleted: !!t.deleted };
}
const parse = txt => { const a = JSON.parse(txt); if (!Array.isArray(a)) throw new Error('bad file'); return a.map(clean).filter(Boolean); };
const pack = list => JSON.stringify([...list].sort((a, b) => a.id < b.id ? -1 : 1), FIELDS, 1);
/* Newest edit of each task wins, so two devices never wipe each other's tasks. */
function merge(a, b) {
  const m = new Map();
  for (const t of [...a, ...b]) {
    const o = m.get(t.id);
    if (!o || t.updated > o.updated || (t.updated === o.updated && JSON.stringify(t) > JSON.stringify(o))) m.set(t.id, t);
  }
  const old = Date.now() - 180 * 864e5;
  return [...m.values()].filter(t => !(t.kind === 'task' && t.deleted && t.updated < old));
}
function load() {
  let raw = null;
  try { raw = localStorage.getItem(TKEY); return raw ? parse(raw) : []; }
  catch (e) { if (raw) try { localStorage.setItem(TKEY + '.damaged', raw); } catch (_) {} return []; }
}
let tasks = load();
/* Clients live in the same list as tasks, so they save and sync together. A task's "by" is the client's id. */
const get = id => tasks.find(t => t.id === id);
const clientId = name => 'c:' + name.trim().toLowerCase();
/* The first version stored a plain name in "by". Turn those names into clients, keeping their color. */
function migrate() {
  const rank = { red: 0, green: 1, yellow: 2 }, made = new Map();
  tasks = tasks.map(t => {
    if (t.kind !== 'task' || !t.by || get(t.by)) return t;
    const id = clientId(t.by);
    if (!get(id)) {
      const c = made.get(id);
      if (!c) made.set(id, clean({ id, kind: 'client', title: t.by.trim(), priority: t.priority, created: t.created, updated: t.updated }));
      else if (rank[t.priority] < rank[c.priority]) c.priority = t.priority;
    }
    return { ...t, by: id, updated: t.updated + 1 };
  }).concat([...made.values()]);
}
migrate();
let cloud = null; try { cloud = JSON.parse(localStorage.getItem(CKEY)); } catch (e) {}
let person = '*', logDay = today(), calMonth = today().slice(0, 7), view = 'tasks', editing = null, lastDay = today();

function store() {
  /* fold in anything another open window saved first */
  tasks = merge(tasks, load());
  try { localStorage.setItem(TKEY, pack(tasks)); return true; }
  catch (e) { toast('Could not save on this computer. Browser storage is full or blocked.'); return false; }
}
function put(t) {
  const old = tasks.find(x => x.id === t.id);
  t.updated = Math.max(Date.now(), (old ? old.updated : 0) + 1);
  tasks = tasks.filter(x => x.id !== t.id).concat(clean(t));
  store(); render(); queueSync();
}
const change = (id, o) => put({ ...get(id), ...o });
const live = () => tasks.filter(t => !t.deleted && t.kind === 'task');
const clients = () => tasks.filter(t => !t.deleted && t.kind === 'client').sort((a, b) => a.title.localeCompare(b.title));
const byName = t => t.by ? get(t.by)?.title || '' : '';
/* The client's color, or red once the due date arrives. Finished tasks keep the color they had that day. */
const prio = t => t.due && t.due <= (t.done ? t.doneOn : today()) ? 'red' : get(t.by)?.priority || 'green';
const open = () => live().filter(t => !t.done);
const doneIn = (a, b) => live().filter(t => t.done && t.doneOn >= a && t.doneOn <= b).sort((x, y) => x.doneOn < y.doneOn ? -1 : x.doneOn > y.doneOn ? 1 : x.doneAt - y.doneAt);
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

function finish(id) {
  const before = { ...get(id) };
  change(id, { done: true, doneOn: today(), doneAt: Date.now() });
  toast('Done. Saved to your work log.', () => put(before));
}

/* ---------- drawing ---------- */
function el(tag, props, ...kids) {
  const e = Object.assign(document.createElement(tag), props || {});
  e.append(...kids.filter(k => k != null && k !== false));
  return e;
}
function row(t) {
  const bits = [];
  if (t.to) bits.push(el('span', { textContent: 'Assigned to ' + t.to }));
  if (t.by) bits.push(el('span', { textContent: 'From ' + byName(t) }));
  if (!t.done && t.due) {
    const late = -diff(t.due, today());
    bits.push(el('span', { className: late >= 0 ? 'late' : '', textContent: late > 0 ? `Overdue by ${late} day${late > 1 ? 's' : ''}` : 'Due ' + rel(t.due) }));
  }
  if (!t.done && t.to && t.follow) bits.push(el('span', { textContent: 'Follow up ' + rel(t.follow) }));
  const tick = el('button', { className: 'tick ' + prio(t) + (t.done ? ' on' : ''), title: t.done ? 'Move back to open tasks' : 'Mark as done' }, el('i'));
  tick.setAttribute('aria-label', tick.title + ': ' + t.title);
  tick.onclick = () => { if (!t.done) return finish(t.id); const b = { ...get(t.id) }; change(t.id, { done: false, doneOn: '', doneAt: 0 }); toast('Moved back to open tasks.', () => put(b)); };
  return el('li', null, tick, el('button', { className: 'open', onclick: () => edit(t) }, el('b', { textContent: t.title }), ...bits, t.note && el('em', { textContent: t.note })));
}
function render() { ({ tasks: drawTasks, clients: drawClients, log: drawLog })[view](); badge(); }

const chasing = () => open().filter(t => t.to && t.follow && t.follow <= today()).sort((a, b) => a.follow < b.follow ? -1 : 1);
function badge() {
  const n = chasing().length;
  document.title = n ? `(${n}) My Tasks` : 'My Tasks';
  try { const p = n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.(); p?.catch(() => {}); } catch (e) {}
}
function drawTasks() {
  const ch = chasing();
  $('chase').replaceChildren(...(ch.length ? ch.map(t => {
    const ago = -diff(t.follow, today());
    const again = (label, n) => el('button', { className: 'ghost', textContent: label, onclick: () => { const b = { ...get(t.id) }; change(t.id, { follow: plus(today(), n) }); toast(`Next follow up with ${t.to}: ${rel(plus(today(), n))}.`, () => put(b)); } });
    return el('div', { className: 'chase' }, el('b', { textContent: 'Ask ' + t.to }),
      el('p', { textContent: t.title + (ago > 0 ? ` (waiting ${ago} day${ago > 1 ? 's' : ''})` : '') }),
      el('div', null, el('button', { className: 'ghost', textContent: "It's done", onclick: () => finish(t.id) }), again('Ask tomorrow', 1), again('In 3 days', 3)));
  }) : [el('p', { className: 'empty', textContent: 'Nobody to chase today.' })]));

  const all = open(), names = new Map();
  all.forEach(t => { const k = t.to.trim().toLowerCase(); if (k) names.set(k, { n: t.to.trim(), c: (names.get(k)?.c || 0) + 1 }); });
  if (person !== '*' && person !== '' && !names.has(person)) person = '*';
  const chip = (key, label, c) => { const b = el('button', { textContent: `${label} ${c}`, onclick: () => { person = key; render(); } }); b.setAttribute('aria-pressed', person === key); return b; };
  $('people').replaceChildren(...(all.length ? [chip('*', 'Everyone', all.length), chip('', 'Mine', all.filter(t => !t.to.trim()).length),
    ...[...names].sort().map(([k, v]) => chip(k, v.n, v.c))] : []));
  const shown = person === '*' ? all : all.filter(t => t.to.trim().toLowerCase() === person);
  const kids = PRIO.map(([p, label]) => {
    const l = shown.filter(t => prio(t) === p).sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : a.created - b.created);
    return l.length ? el('div', { className: 'group ' + p }, el('h2', null, label, el('span', { textContent: l.length })), el('ul', { className: 'rows' }, ...l.map(row))) : null;
  }).filter(Boolean);
  if (!kids.length) kids.push(el('p', { className: 'empty', textContent: all.length ? 'No open tasks here.' : 'No open tasks. Add your first one with the button at the top.' }));
  $('groups').replaceChildren(...kids);
}
function drawClients() {
  const all = open(), l = clients();
  $('clientList').replaceChildren(...(l.length ? PRIO.map(([p, label]) => {
    const g = l.filter(c => c.priority === p);
    return g.length ? el('div', { className: 'group ' + p }, el('h2', null, label, el('span', { textContent: g.length })), el('ul', { className: 'rows' }, ...g.map(c => {
      const n = all.filter(t => t.by === c.id).length;
      return el('li', null, el('button', { className: 'open wide', onclick: () => editClient(c) }, el('b', { textContent: c.title }), el('span', { textContent: n ? `${n} open task${n > 1 ? 's' : ''}` : 'No open tasks' })));
    }))) : null;
  }).filter(Boolean) : [el('p', { className: 'empty', textContent: 'No clients yet. Add one here, or while adding a task.' })]));
}
function drawLog() {
  const [y, m] = calMonth.split('-').map(Number), first = new Date(y, m - 1, 1), days = new Date(y, m, 0).getDate();
  $('calTitle').textContent = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const count = {}; live().forEach(t => { if (t.done) count[t.doneOn] = (count[t.doneOn] || 0) + 1; });
  const cells = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => el('span', { textContent: d }));
  for (let i = 0; i < (first.getDay() + 6) % 7; i++) cells.push(el('span'));
  for (let d = 1; d <= days; d++) {
    const s = calMonth + '-' + String(d).padStart(2, '0'), n = count[s] || 0;
    const b = el('button', { className: s === today() ? 'today' : '', onclick: () => { logDay = s; render(); $('cal').querySelector('[aria-pressed=true]')?.focus(); } }, String(d), el('small', { textContent: n || '' }));
    b.setAttribute('aria-pressed', s === logDay);
    b.setAttribute('aria-label', `${nice(s, { day: 'numeric', month: 'long' })}, ${n} completed`);
    cells.push(b);
  }
  $('cal').replaceChildren(...cells);
  const l = doneIn(logDay, logDay);
  $('logTitle').textContent = nice(logDay, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  $('logCount').textContent = l.length ? `${l.length} task${l.length > 1 ? 's' : ''} completed` : '';
  $('logAdd').disabled = logDay > today();
  $('logList').replaceChildren(l.length ? el('ul', { className: 'rows log' }, ...l.map(row)) : el('p', { className: 'empty', textContent: 'No completed tasks on this day.' }));
}
function show(v) {
  view = v;
  for (const [k, n] of [['tasks', 'Tasks'], ['clients', 'Clients'], ['log', 'Log']]) { $('view' + n).hidden = v !== k; $('tab' + n).setAttribute('aria-pressed', v === k); }
  render();
}
let toastT;
function toast(msg, undo) {
  $('toast').firstElementChild.textContent = msg; $('undo').hidden = !undo;
  $('undo').onclick = () => { $('toast').hidden = true; undo(); };
  $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, 7000);
}

/* ---------- add and edit ---------- */
const F = $('taskForm').elements;
let followTouched = false;
function edit(t, doneOn) {
  editing = t ? t.id : null; followTouched = !!t;
  const v = t || { title: '', by: null, to: '', due: '', follow: '', note: '', done: !!doneOn, doneOn: doneOn || '' };
  $('dlgTitle').textContent = t ? 'Edit task' : doneOn ? 'Add finished work' : 'Add task';
  $('save').textContent = t ? 'Save changes' : doneOn ? 'Add to work log' : 'Add task';
  for (const k of ['title', 'to', 'due', 'follow', 'note', 'doneOn']) F[k].value = v[k];
  const list = clients(), cur = v.by && get(v.by);
  if (cur && cur.deleted) list.push(cur);
  F.by.replaceChildren(el('option', { value: '', textContent: 'Choose from your list', disabled: true }), ...list.map(c => el('option', { value: c.id, textContent: c.title })),
    el('option', { value: OWN, textContent: 'My own task' }), el('option', { value: NEW, textContent: '+ Add new person or client' }));
  F.by.value = v.by === null ? '' : v.by || OWN;
  F.newName.value = ''; F.newPrio.value = 'red'; byUI();
  $('del').hidden = !t; $('doneL').hidden = !v.done; F.doneOn.required = v.done; F.doneOn.max = today();
  $('taskForm').dataset.done = v.done ? '1' : '';
  const names = new Map(); live().forEach(x => { const n = x.to.trim(); if (n) names.set(n.toLowerCase(), n); });
  $('names').replaceChildren(...[...names.values()].sort().map(n => el('option', { value: n })));
  followUI(); $('taskDlg').showModal(); F.title.focus();
}
const OWN = '@own', NEW = '@new';
function byUI() {
  const v = F.by.value, isNew = v === NEW;
  $('newBox').hidden = $('newBox').disabled = !isNew;
  const c = get(v), p = isNew ? F.newPrio.value : c ? c.priority : v === OWN ? 'green' : '', due = F.due.value;
  const red = p === 'red' || (due && due <= today());
  $('hint').dataset.p = p && !$('taskForm').dataset.done ? (red ? 'red' : p) : '';
  $('hint').textContent = !$('hint').dataset.p ? '' : p === 'red' ? 'This task will be red.' : red ? 'This task will be red because it is due.'
    : `This task will be ${p}` + (due ? `, then turn red on ${nice(due)}.` : '. Add a due date and it turns red that day.');
  F.newName.setCustomValidity(isNew && nameTaken(F.newName.value) ? 'This name is already in your list.' : '');
}
F.by.onchange = () => { byUI(); if (F.by.value === NEW) F.newName.focus(); };
F.newName.oninput = F.due.oninput = byUI;
F.newPrio.forEach(r => { r.onchange = byUI; });
const nameTaken = (n, except) => clients().some(c => c.id !== except && same(c.title, n));
function addClient(name, priority) {
  let id = clientId(name); const old = get(id);
  if (old && !old.deleted) id = 'c:' + crypto.randomUUID();
  put({ id, kind: 'client', title: name.trim(), priority, created: Date.now() });
  return id;
}

/* Giving a task to someone sets a follow up for tomorrow, so none get forgotten. */
function followUI() {
  const on = !!F.to.value.trim() && !$('taskForm').dataset.done;
  $('followL').hidden = !on;
  if (on && !F.follow.value && (!followTouched || (editing && !get(editing).to))) F.follow.value = plus(today(), 1);
}
F.to.oninput = followUI;
F.follow.oninput = () => { followTouched = true; };
$('taskForm').onsubmit = e => {
  const title = F.title.value.trim(), done = !!$('taskForm').dataset.done;
  if (!title) { e.preventDefault(); F.title.value = ''; F.title.reportValidity(); return; }
  if (F.by.value === NEW && !F.newName.value.trim()) { e.preventDefault(); F.newName.value = ''; F.newName.reportValidity(); return; }
  const by = F.by.value === NEW ? addClient(F.newName.value, F.newPrio.value) : F.by.value === OWN ? '' : F.by.value;
  const old = editing && get(editing), to = F.to.value.trim();
  const t = { ...(old || { id: crypto.randomUUID(), created: Date.now(), doneAt: done ? Date.now() : 0 }), title, by, to,
    due: F.due.value, follow: to ? F.follow.value : '', note: F.note.value.trim() };
  /* "done" may have changed on another device while this box was open */
  if (done) { t.done = true; t.doneOn = F.doneOn.value; }
  if (!old && !done && person !== '*' && !same(person, to)) person = '*';
  put(t);
};
$('del').onclick = () => { const b = { ...get(editing) }; $('taskDlg').close(); change(b.id, { deleted: true }); toast('Task deleted.', () => put(b)); };

/* ---------- clients ---------- */
const C = $('clientForm').elements;
let editingC = null;
function editClient(c) {
  editingC = c ? c.id : null;
  $('clientT').textContent = c ? 'Edit client' : 'Add client';
  C.cname.value = c ? c.title : ''; C.cprio.value = c ? c.priority : 'red'; C.cname.setCustomValidity('');
  $('clientDel').hidden = !c; $('clientDlg').showModal(); C.cname.focus();
}
C.cname.oninput = () => C.cname.setCustomValidity(nameTaken(C.cname.value, editingC) ? 'This name is already in your list.' : '');
$('clientForm').onsubmit = e => {
  const n = C.cname.value.trim();
  if (!n) { e.preventDefault(); C.cname.value = ''; C.cname.reportValidity(); return; }
  editingC ? change(editingC, { title: n, priority: C.cprio.value }) : addClient(n, C.cprio.value);
};
$('clientDel').onclick = () => { const b = { ...get(editingC) }; $('clientDlg').close(); change(b.id, { deleted: true }); toast('Removed from your list. Their tasks stay.', () => put(b)); };
$('clientAdd').onclick = () => editClient();
$('tabClients').onclick = () => show('clients');

/* ---------- export ---------- */
const X = $('expForm').elements;
function setRange(r) {
  const t = today();
  if (r === 'day') { X.from.value = X.to.value = logDay; }
  if (r === 'week') { X.from.value = plus(t, -((toDate(t).getDay() + 6) % 7)); X.to.value = t; }
  if (r === 'month') { X.from.value = t.slice(0, 8) + '01'; X.to.value = t; }
  expCount();
}
function expCount() {
  const bad = X.from.value > X.to.value, n = bad ? 0 : doneIn(X.from.value, X.to.value).length;
  $('expCount').textContent = bad ? 'The From date is after the To date.' : n ? `${n} completed task${n > 1 ? 's' : ''} in this range.` : 'No completed tasks in this range.';
  $('expGo').disabled = !n;
}
/* quotes text safely and stops Excel from running a task title as a formula */
const cell = v => '"' + (/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replace(/"/g, '""') + '"';
$('expForm').onsubmit = () => {
  const a = X.from.value, b = X.to.value, label = Object.fromEntries(PRIO);
  const rows = [['Completed on', 'Task', 'Priority', 'Assigned by', 'Assigned to', 'Due date', 'Notes'],
    ...doneIn(a, b).map(t => [t.doneOn, t.title, label[prio(t)], byName(t) || 'Me', t.to || 'Me', t.due, t.note])];
  const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = el('a', { href: url, download: a === b ? `work-log ${a}.csv` : `work-log ${a} to ${b}.csv` });
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
};

/* ---------- cloud sync (a tasks.json file in your private GitHub repo) ---------- */
let syncing = false, again = false, syncT, state = '';
const LABEL = { off: 'Set up cloud sync', ok: 'Synced', wait: 'Syncing', offline: 'Offline, saved here', bad: 'Sync problem' };
function setState(s, why) {
  state = s; $('sync').dataset.s = s === 'offline' ? 'wait' : s;
  $('sync').lastElementChild.textContent = LABEL[s]; $('sync').title = why || '';
  $('syncErr').textContent = s === 'bad' ? why : '';
}
class SyncErr extends Error {}
async function api(c, path, opt = {}) {
  const r = await fetch('https://api.github.com/repos/' + c.repo + path, { cache: 'no-store', ...opt, signal: AbortSignal.timeout(25000),
    headers: { Authorization: 'Bearer ' + c.token, Accept: 'application/vnd.github+json', ...(opt.headers || {}) } });
  if (r.status === 401) throw new SyncErr('GitHub did not accept the token. It may have expired. Paste a new one here.');
  return r;
}
const enc = s => { const b = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < b.length; i += 8192) o += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(o); };
const dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

async function checkRepo(c) {
  const r = await api(c, '');
  if (r.status === 404) throw new SyncErr('Repo not found. Check the name, and that the token has access to it.');
  if (!r.ok) throw new SyncErr('GitHub answered with error ' + r.status + '.');
  if (!(await r.json()).private) throw new SyncErr('That repo is public, so anyone could read your tasks. Use a private one.');
}
async function round(c) {
  for (let i = 0; i < 4; i++) {
    const r = await api(c, '/contents/tasks.json');
    let sha, remote = [];
    if (r.ok) {
      const j = await r.json(); sha = j.sha;
      let txt = j.content ? dec(j.content) : '';
      if (!txt && j.size) { const q = await api(c, '/contents/tasks.json', { headers: { Accept: 'application/vnd.github.raw+json' } }); if (!q.ok) throw new SyncErr('GitHub answered with error ' + q.status + '.'); txt = await q.text(); }
      try { remote = txt.trim() ? parse(txt) : []; } catch (e) { throw new SyncErr('tasks.json on GitHub is damaged, so nothing was overwritten.'); }
    } else if (r.status === 404) await checkRepo(c);
    else throw new SyncErr('GitHub answered with error ' + r.status + '.');
    if (cloud !== c) return;
    const before = pack(tasks); tasks = merge(tasks, remote); migrate(); store();
    if (pack(tasks) !== before) render();
    const body = pack(tasks);
    if (sha && body === pack(remote)) return;
    if (!sha && !tasks.length) return;
    const w = await api(c, '/contents/tasks.json', { method: 'PUT', body: JSON.stringify({ message: 'Update tasks', content: enc(body), ...(sha ? { sha } : {}) }) });
    if (w.ok) return;
    if (w.status === 403 || w.status === 404) throw new SyncErr('The token can read but not save. Give it Contents: Read and write.');
    if (w.status !== 409 && w.status !== 422) throw new SyncErr('GitHub answered with error ' + w.status + '.');
    await new Promise(z => setTimeout(z, 400 * (i + 1)));
  }
  throw new SyncErr('GitHub is busy. It will try again in a minute.');
}
async function sync() {
  if (!cloud) return setState('off');
  if (!navigator.onLine) return setState('offline');
  if (syncing) { again = true; return; }
  syncing = true; const c = cloud; if (state !== 'ok') setState('wait');
  try { await round(c); if (cloud === c) setState('ok'); }
  catch (e) { if (cloud === c) e instanceof SyncErr ? setState('bad', e.message) : setState('offline', 'Could not reach GitHub. It will keep trying.'); }
  syncing = false;
  if (again) { again = false; sync(); }
}
function queueSync() { if (!cloud) return; setState(navigator.onLine ? 'wait' : 'offline'); clearTimeout(syncT); syncT = setTimeout(sync, 1200); }

const S = $('syncForm').elements;
$('sync').onclick = () => {
  S.repo.value = cloud ? cloud.repo : ''; S.token.value = ''; S.token.required = true;
  $('disc').hidden = !cloud; $('syncGo').textContent = cloud ? 'Replace token' : 'Connect';
  $('syncInfo').textContent = cloud ? 'Your tasks are saved on this computer and backed up to your private GitHub repo.' : 'Your tasks are saved on this computer. Connect a private GitHub repo to back them up too.';
  if (state !== 'bad') $('syncErr').textContent = '';
  $('syncDlg').showModal();
};
$('syncForm').onsubmit = async e => {
  e.preventDefault();
  const c = { repo: S.repo.value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/(\.git)?\/*$/, ''), token: S.token.value.trim() };
  $('syncErr').textContent = '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo)) { $('syncErr').textContent = 'Write the repo as yourname/task-data.'; return; }
  $('syncGo').disabled = true;
  try {
    await checkRepo(c);
    cloud = c; localStorage.setItem(CKEY, JSON.stringify(c)); $('syncDlg').close(); toast('Connected. Your tasks now back up by themselves.'); sync();
  } catch (x) { $('syncErr').textContent = x instanceof SyncErr ? x.message : 'Could not reach GitHub. Check your internet and try again.'; }
  $('syncGo').disabled = false;
};
$('disc').onclick = () => { cloud = null; localStorage.removeItem(CKEY); setState('off'); $('syncDlg').close(); toast('Disconnected. Your tasks are still on this computer.'); };

/* ---------- wiring ---------- */
$('add').onclick = () => edit();
$('tabTasks').onclick = () => show('tasks');
$('tabLog').onclick = () => show('log');
$('logAdd').onclick = () => edit(null, logDay);
$('logExport').onclick = () => { setRange('day'); $('expDlg').showModal(); };
document.querySelectorAll('[data-range]').forEach(b => { b.onclick = () => setRange(b.dataset.range); });
X.from.onchange = X.to.onchange = expCount;
document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });
const month = n => { const [y, m] = calMonth.split('-').map(Number); calMonth = iso(new Date(y, m - 1 + n, 1)).slice(0, 7); render(); };
$('calPrev').onclick = () => month(-1);
$('calNext').onclick = () => month(1);
$('calToday').onclick = () => { logDay = today(); calMonth = logDay.slice(0, 7); render(); };
addEventListener('online', sync);
addEventListener('offline', () => cloud && setState('offline'));
addEventListener('storage', e => {
  if (e.key === TKEY) { tasks = merge(tasks, load()); render(); }
  if (e.key === CKEY) { try { cloud = JSON.parse(e.newValue); } catch (_) { cloud = null; } sync(); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) tickOver(); });
function tickOver() {
  if (today() !== lastDay) { if (logDay === lastDay) { logDay = today(); calMonth = logDay.slice(0, 7); } lastDay = today(); render(); }
  sync();
}
setInterval(tickOver, 60000);
let promptEv;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); promptEv = e; $('install').hidden = false; });
addEventListener('appinstalled', () => { $('install').hidden = true; });
$('install').onclick = async () => { if (!promptEv) return; promptEv.prompt(); await promptEv.userChoice; promptEv = null; $('install').hidden = true; };
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
navigator.storage?.persist?.().catch(() => {});
render(); setState(cloud ? 'wait' : 'off'); sync();
