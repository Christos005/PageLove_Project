// Support Desk Demo – ticket board.
// Talks to Pagelove directly over HTTP: POST adds a ticket to a lane, MOVE
// relocates it, DELETE removes it. The stored page is the source of truth;
// after each change (ours or anyone else's, via Server-Sent Events) the board
// is re-read from the server and re-rendered.

const PAGE = '/index.html';
const LANES = [
  ['lane-new', 'New'],
  ['lane-progress', 'In progress'],
  ['lane-waiting', 'Waiting on customer'],
  ['lane-solved', 'Solved'],
];

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let busy = 0;
let dragId = null;

// ---------- feedback ----------
function toast(msg, kind = 'info') {
  let box = $('#toast');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toast';
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    document.body.append(box);
  }
  box.textContent = msg;
  box.className = `show ${kind}`;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (box.className = ''), 3500);
}

async function explain(res) {
  if (res.status === 401 || res.status === 403) return 'That change is not allowed.';
  if (res.status === 422) return 'The server rejected that ticket as invalid.';
  if (res.status === 409 || res.status === 412) return 'Someone else changed the board – refreshed.';
  if (res.status === 416 || res.status === 404) return 'That ticket no longer exists – refreshed.';
  return `Save failed (HTTP ${res.status}).`;
}

// ---------- rendering ----------
const fmtDate = (iso) => {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ', ' +
    d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
};

function enhanceTicket(li) {
  if (li.querySelector('.ticket-ui')) return;
  li.draggable = true;
  li.tabIndex = -1;
  const prio = li.querySelector('[itemprop="priority"]');
  const level = prio?.getAttribute('value') || 'Normal';
  li.dataset.prio = level;

  const time = li.querySelector('time[itemprop="created"]');
  if (time) time.textContent = fmtDate(time.getAttribute('datetime'));

  const ui = document.createElement('div');
  ui.className = 'ticket-ui';

  const badge = document.createElement('span');
  badge.className = `badge prio-${level.toLowerCase()}`;
  badge.textContent = level;
  li.querySelector('h3')?.before(badge);

  const label = document.createElement('label');
  label.className = 'move';
  const sr = document.createElement('span');
  sr.textContent = 'Move to';
  const select = document.createElement('select');
  select.setAttribute('aria-label', `Move “${li.querySelector('h3')?.textContent ?? 'ticket'}” to`);
  const current = li.parentElement?.id;
  for (const [id, name] of LANES) {
    const o = document.createElement('option');
    o.value = id;
    o.textContent = name;
    if (id === current) o.selected = true;
    select.append(o);
  }
  select.addEventListener('change', () => moveTicket(li.id, select.value, null));
  label.append(sr, select);

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'link danger';
  del.textContent = 'Delete';
  del.addEventListener('click', () => askDelete(li, ui, del));

  ui.append(label, del);
  li.append(ui);
}

function askDelete(li, ui, del) {
  if (ui.querySelector('.confirm')) return;
  del.hidden = true;
  const box = document.createElement('span');
  box.className = 'confirm';
  const q = document.createElement('span');
  q.textContent = 'Delete?';
  const yes = document.createElement('button');
  yes.type = 'button';
  yes.className = 'link danger';
  yes.textContent = 'Yes, delete';
  yes.addEventListener('click', () => deleteTicket(li.id));
  const no = document.createElement('button');
  no.type = 'button';
  no.className = 'link';
  no.textContent = 'Cancel';
  no.addEventListener('click', () => { box.remove(); del.hidden = false; del.focus(); });
  box.append(q, yes, no);
  ui.append(box);
  no.focus();
}

function refreshCounts() {
  for (const [id] of LANES) {
    const lane = document.getElementById(id);
    const n = lane ? lane.querySelectorAll(':scope > li.ticket').length : 0;
    const badge = $(`[data-count-for="${id}"]`);
    if (badge) {
      badge.textContent = n;
      badge.setAttribute('aria-label', `${n} ticket${n === 1 ? '' : 's'}`);
    }
    if (lane) lane.classList.toggle('is-empty', n === 0);
  }
}

function enhanceBoard() {
  $$('#board li.ticket').forEach(enhanceTicket);
  refreshCounts();
}

// Re-read the board from the server and swap it in.
async function sync() {
  if (busy) { sync.again = true; return; }
  try {
    const res = await fetch(`${PAGE}?cb=${Date.now()}`, {
      headers: { Range: 'selector=#board', Accept: 'text/html' },
      cache: 'no-store',
    });
    if (!res.ok) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = (await res.text()).trim();
    const fresh = tpl.content.querySelector('#board');
    if (!fresh) return;
    const focusedId = document.activeElement?.closest?.('li.ticket')?.id;
    $('#board').replaceWith(fresh);
    wireLanes();
    enhanceBoard();
    if (focusedId) document.getElementById(focusedId)?.querySelector('select')?.focus();
  } catch { /* offline: keep what we have */ }
}

// ---------- writes ----------
async function write(fn) {
  busy++;
  try { return await fn(); }
  finally {
    busy--;
    if (!busy) { sync.again = false; await sync(); }
  }
}

function buildTicket({ title, customer, priority, description }) {
  const id = 't-' + crypto.getRandomValues(new Uint32Array(2)).reduce((s, n) => s + n.toString(36), '');
  const li = document.createElement('li');
  li.className = 'ticket';
  li.id = id;
  li.setAttribute('itemscope', '');
  li.setAttribute('itemtype', 'urn:support:Ticket');
  const add = (tag, prop, text) => {
    const el = document.createElement(tag);
    el.setAttribute('itemprop', prop);
    if (text != null) el.textContent = text;
    li.append(el);
    return el;
  };
  add('h3', 'title', title);
  add('p', 'customer', customer);
  add('data', 'priority').setAttribute('value', priority);
  if (description) add('p', 'description', description);
  const now = new Date();
  add('time', 'created', now.toUTCString().slice(5, 16)).setAttribute('datetime', now.toISOString().replace(/\.\d+Z$/, 'Z'));
  return li;
}

async function addTicket(form) {
  const data = Object.fromEntries(new FormData(form));
  const ticket = {
    title: data.title.trim().slice(0, 120),
    customer: data.customer.trim().slice(0, 80),
    priority: ['Low', 'Normal', 'High'].includes(data.priority) ? data.priority : 'Normal',
    description: (data.description || '').trim().slice(0, 500),
  };
  const status = $('#form-status');
  if (!ticket.title || !ticket.customer) {
    status.textContent = 'Title and customer name are required.';
    return;
  }
  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  status.textContent = 'Saving…';
  const li = buildTicket(ticket);
  await write(async () => {
    try {
      const res = await fetch(PAGE, {
        method: 'POST',
        headers: { Range: 'selector=#lane-new; placement=prepend', 'Content-Type': 'text/html' },
        body: li.outerHTML,
      });
      if (res.ok) {
        form.reset();
        status.textContent = 'Ticket added to New.';
        $('#f-title').focus();
      } else {
        status.textContent = await explain(res);
      }
    } catch {
      status.textContent = 'Network error – ticket not saved.';
    } finally {
      btn.disabled = false;
    }
  });
}

async function moveTicket(id, laneId, beforeId) {
  const li = document.getElementById(id);
  const lane = document.getElementById(laneId);
  if (!li || !lane || id === beforeId) return;
  const before = beforeId ? document.getElementById(beforeId) : null;
  if (!before && li.parentElement === lane && lane.lastElementChild === li) return;
  if (before && before.previousElementSibling === li) return;

  // Optimistic update
  if (before) before.before(li); else lane.append(li);
  refreshCounts();
  const sel = li.querySelector('.move select');
  if (sel) sel.value = laneId;

  await write(async () => {
    try {
      const res = await fetch(PAGE, {
        method: 'MOVE',
        headers: {
          Range: `selector=#${CSS.escape(id)}`,
          Destination: PAGE,
          'Destination-Range': before
            ? `selector=#${CSS.escape(beforeId)}; placement=before`
            : `selector=#${CSS.escape(laneId)}; placement=append`,
        },
      });
      if (res.ok) toast(`Moved to ${LANES.find(([l]) => l === laneId)[1]}.`);
      else toast(await explain(res), 'error');
    } catch {
      toast('Network error – move not saved.', 'error');
    }
  });
}

async function deleteTicket(id) {
  const li = document.getElementById(id);
  if (!li) return;
  li.classList.add('leaving');
  await write(async () => {
    try {
      const res = await fetch(PAGE, { method: 'DELETE', headers: { Range: `selector=#${CSS.escape(id)}` } });
      if (res.ok) toast('Ticket deleted.');
      else toast(await explain(res), 'error');
    } catch {
      toast('Network error – ticket not deleted.', 'error');
    }
  });
}

// ---------- drag and drop ----------
function wireLanes() {
  for (const lane of $$('#board ol.lane')) {
    lane.addEventListener('dragover', (e) => {
      if (!dragId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      lane.classList.add('drop-target');
    });
    lane.addEventListener('dragleave', (e) => {
      if (!lane.contains(e.relatedTarget)) lane.classList.remove('drop-target');
    });
    lane.addEventListener('drop', (e) => {
      e.preventDefault();
      lane.classList.remove('drop-target');
      const id = dragId || e.dataTransfer.getData('text/plain');
      if (!id) return;
      const over = e.target.closest('li.ticket');
      let beforeId = null;
      if (over && over.id !== id) {
        const r = over.getBoundingClientRect();
        const below = e.clientY > r.top + r.height / 2;
        const anchor = below ? over.nextElementSibling : over;
        beforeId = anchor && anchor.matches('li.ticket') ? anchor.id : null;
      }
      moveTicket(id, lane.id, beforeId);
    });
  }
}

document.addEventListener('dragstart', (e) => {
  const li = e.target.closest?.('li.ticket');
  if (!li) return;
  dragId = li.id;
  e.dataTransfer.setData('text/plain', li.id);
  e.dataTransfer.effectAllowed = 'move';
  li.classList.add('dragging');
});
document.addEventListener('dragend', (e) => {
  e.target.closest?.('li.ticket')?.classList.remove('dragging');
  $$('.drop-target').forEach((l) => l.classList.remove('drop-target'));
  dragId = null;
});

// ---------- live updates ----------
function listen() {
  let timer;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => (busy ? null : sync()), 250); };
  try {
    const es = new EventSource(PAGE);
    es.addEventListener('mutation', later);
    es.addEventListener('reset', (e) => { e.preventDefault?.(); later(); });
    es.onmessage = later;
  } catch { /* fall back to polling only */ }
  // Safety net in case the stream drops.
  setInterval(() => { if (!document.hidden && !dragId) sync(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
}

// ---------- start ----------
$('#ticket-form').addEventListener('submit', (e) => { e.preventDefault(); addTicket(e.target); });
wireLanes();
enhanceBoard();
listen();
