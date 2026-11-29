// Support Desk Demo – help centre: search, category filter and
// "Was this helpful?" counters. Visitors can only update the two counters
// (enforced by the server's authorization rules and shape constraints).

const PAGE = '/help.html';
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let activeCat = 'All';

// ---------- one vote per article per browser ----------
const store = {
  get(id) { try { return localStorage.getItem(`kb-vote:${id}`); } catch { return null; } },
  set(id, v) { try { localStorage.setItem(`kb-vote:${id}`, v); } catch { /* ignore */ } },
};

// ---------- search & filter ----------
const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

function applyFilter() {
  const words = norm($('#q').value).split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const art of $$('#articles article.kb')) {
    const text = norm(art.querySelector('.kb-content')?.textContent ?? '');
    const catOk = activeCat === 'All' || art.dataset.category === activeCat;
    const ok = catOk && words.every((w) => text.includes(w));
    art.hidden = !ok;
    if (ok) shown++;
  }
  const total = $$('#articles article.kb').length;
  $('#no-results').hidden = shown !== 0;
  $('#result-count').textContent = shown === total ? `${total} articles` : `${shown} of ${total} articles`;
}

function buildChips() {
  const cats = ['All', ...new Set($$('#articles article.kb').map((a) => a.dataset.category).filter(Boolean))];
  if (!cats.includes(activeCat)) activeCat = 'All';
  const box = $('#cats');
  box.replaceChildren(...cats.map((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = c;
    b.setAttribute('aria-pressed', String(c === activeCat));
    b.addEventListener('click', () => { activeCat = c; buildChips(); applyFilter(); });
    return b;
  }));
}

// ---------- votes ----------
function enhanceArticle(art) {
  if (art.querySelector('.vote')) return;
  const fb = art.querySelector('.feedback');
  if (!fb) return;
  const count = (k) => Number(fb.querySelector(`[itemprop="${k}"]`)?.getAttribute('value') || 0);

  const box = document.createElement('div');
  box.className = 'vote';
  const q = document.createElement('span');
  q.textContent = 'Was this helpful?';
  box.append(q);
  const voted = store.get(art.id);
  for (const [k, label] of [['yes', 'Yes'], ['no', 'No']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'vote-btn';
    b.dataset.kind = k;
    b.innerHTML = `${label} <span class="n"></span>`;
    b.querySelector('.n').textContent = count(k);
    b.setAttribute('aria-label', `${label}, ${count(k)} so far`);
    if (voted) {
      b.disabled = true;
      if (voted === k) b.classList.add('chosen');
    }
    b.addEventListener('click', () => vote(art, k, box));
    box.append(b);
  }
  const thanks = document.createElement('span');
  thanks.className = 'thanks';
  thanks.setAttribute('role', 'status');
  if (voted) thanks.textContent = 'Thanks for your feedback.';
  box.append(thanks);
  fb.after(box);
}

async function vote(art, kind, box) {
  if (store.get(art.id)) return;
  $$('button', box).forEach((b) => (b.disabled = true));
  const thanks = box.querySelector('.thanks');
  thanks.textContent = 'Saving…';
  const selector = `#${CSS.escape(art.id)} > div.feedback > data[itemprop="${kind}"]`;

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      // Read the current counter and its version…
      const cur = await fetch(`${PAGE}?cb=${Date.now()}`, {
        headers: { Range: `selector=${selector}`, Accept: 'text/html' }, cache: 'no-store',
      });
      if (!cur.ok) break;
      const tpl = document.createElement('template');
      tpl.innerHTML = (await cur.text()).trim();
      const n = Number(tpl.content.querySelector('data')?.getAttribute('value') || 0);
      const etag = cur.headers.get('ETag');
      // …then write n + 1 only if nobody else voted in between.
      const headers = { Range: `selector=${selector}`, 'Content-Type': 'text/html' };
      if (etag) headers['If-Match'] = etag;
      const res = await fetch(PAGE, {
        method: 'PUT', headers, body: `<data itemprop="${kind}" value="${n + 1}"></data>`,
      });
      if (res.ok) {
        store.set(art.id, kind);
        const btn = box.querySelector(`[data-kind="${kind}"]`);
        btn.classList.add('chosen');
        btn.querySelector('.n').textContent = n + 1;
        thanks.textContent = 'Thanks for your feedback.';
        return;
      }
      if (res.status !== 412 && res.status !== 409) break;
      await new Promise((r) => setTimeout(r, 150 + Math.random() * 300));
    } catch { break; }
  }
  thanks.textContent = 'Sorry, your vote could not be saved.';
  $$('button', box).forEach((b) => (b.disabled = false));
}

// ---------- live updates ----------
async function sync() {
  try {
    const res = await fetch(`${PAGE}?cb=${Date.now()}`, {
      headers: { Range: 'selector=#articles', Accept: 'text/html' }, cache: 'no-store',
    });
    if (!res.ok) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = (await res.text()).trim();
    const fresh = tpl.content.querySelector('#articles');
    if (!fresh) return;
    if (document.activeElement?.closest?.('#articles')) return; // don't yank focus mid-vote
    $('#articles').replaceWith(fresh);
    init();
  } catch { /* ignore */ }
}

function listen() {
  let t;
  const later = () => { clearTimeout(t); t = setTimeout(sync, 300); };
  try {
    const es = new EventSource(PAGE);
    es.addEventListener('mutation', later);
    es.onmessage = later;
  } catch { /* ignore */ }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
}

function init() {
  $$('#articles article.kb').forEach(enhanceArticle);
  buildChips();
  applyFilter();
}

$('#q').addEventListener('input', applyFilter);
init();
listen();
