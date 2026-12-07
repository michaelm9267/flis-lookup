// FLIS Lookup phone app. All data comes from static files published with the
// app (built from DLA's free PUB LOG release by build-site.js), so there is no
// server, database or per-search cost. Each search downloads one small
// gzip-compressed chunk; the service worker keeps viewed chunks for offline use.

import { openScanner, parseScan, formatName, warmUp } from './scanner.js';
import { readCodes, warmUpOcr } from './ocr.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('flis.' + k)) ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem('flis.' + k, JSON.stringify(v)); },
};
const state = { type: 'auto' };

// =====================================================================
// Data access
// =====================================================================
let manifest = null;
async function getManifest() {
  if (manifest) return manifest;
  let res;
  try { res = await fetch('d/manifest.json', { cache: 'no-cache' }); } catch { throw new Error("Can't reach the app's data. Check your connection."); }
  if (!res.ok) throw new Error('No FLIS data has been published with this app yet.');
  manifest = await res.json();
  return manifest;
}

async function gunzipText(res) {
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }
  return new TextDecoder().decode(buf); // the host already unpacked it
}

const chunkCache = new Map();
/** Loads one chunk as [[key, rawValue], ...]. */
async function loadChunk(kind, idx) {
  const m = await getManifest();
  const id = `${kind}/${idx}`;
  if (!chunkCache.has(id)) {
    chunkCache.set(id, (async () => {
      let res;
      try { res = await fetch(`d/${m.build}/${kind}/${idx}.gz`); } catch { res = null; }
      if (!res?.ok) throw Object.assign(new Error("You're offline, and this part of the data isn't saved on this phone yet."), { offline: true });
      return (await gunzipText(res)).split('\n').map((l) => { const t = l.indexOf('\t'); return [l.slice(0, t), l.slice(t + 1)]; });
    })());
    if (chunkCache.size > 60) chunkCache.delete(chunkCache.keys().next().value);
  }
  try { return await chunkCache.get(id); } catch (e) { chunkCache.delete(id); throw e; }
}

/** Index of the last chunk whose first key is below key (or equal, when equal is true). */
function chunkFor(firsts, key, equal) {
  let lo = 0, hi = firsts.length - 1, ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (firsts[mid] < key || (equal && firsts[mid] === key)) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/** Finds the one line for a unique key (NIIN or CAGE). */
async function getOne(kind, key) {
  const m = await getManifest();
  const firsts = m.chunks[kind];
  if (!firsts?.length) return null;
  const rows = await loadChunk(kind, chunkFor(firsts, key, true));
  const hit = rows.find(([k]) => k === key);
  return hit ? JSON.parse(hit[1]) : null;
}

/** Lines whose key equals key (or starts with it), reading on into later chunks. */
async function scan(kind, key, { prefix = false, limit = 200, maxChunks = 4 } = {}) {
  const m = await getManifest();
  const firsts = m.chunks[kind];
  const out = [];
  if (!firsts?.length) return { rows: out, more: false };
  const matches = (k) => (prefix ? k.startsWith(key) : k === key);
  for (let c = chunkFor(firsts, key, false), n = 0; c < firsts.length && n < maxChunks; c++, n++) {
    for (const [k, v] of await loadChunk(kind, c)) {
      if (k < key) continue;
      if (!matches(k)) return { rows: out, more: false };
      if (out.length >= limit) return { rows: out, more: true };
      out.push([k, v]);
    }
  }
  return { rows: out, more: out.length >= limit };
}

let namesList = null;
async function getNames() {
  if (namesList) return namesList;
  const m = await getManifest();
  if (!m.counts.names) return (namesList = []);
  const res = await fetch(`d/${m.build}/names.gz`).catch(() => null);
  if (!res?.ok) throw new Error("You're offline, and item-name search isn't saved on this phone yet.");
  namesList = (await gunzipText(res)).split('\n').map((l) => { const [n, c] = l.split('\t'); return [n, Number(c)]; });
  return namesList;
}

// =====================================================================
// Input detection
// =====================================================================
function detect(raw, forced) {
  const q = raw.trim();
  const digits = q.replace(/[\s-]/g, '');
  if (forced === 'nsn' || (forced === 'auto' && /^\d{13}$|^\d{9}$/.test(digits))) {
    if (/^\d{13}$/.test(digits)) return { type: 'nsn', niin: digits.slice(4), fsc: digits.slice(0, 4) };
    if (/^\d{9}$/.test(digits)) return { type: 'nsn', niin: digits };
    return { type: 'nsn', error: 'An NSN is 13 digits (e.g. 4820-01-523-4482). A NIIN is the last 9.' };
  }
  if (forced === 'cage') {
    const c = q.toUpperCase();
    return /^[A-Z0-9]{5}$/.test(c) ? { type: 'cage', cage: c } : { type: 'cage', error: 'A CAGE code is 5 letters or digits.' };
  }
  if (forced === 'part') return q ? { type: 'part', pn: q.toUpperCase() } : { type: 'none' };
  if (forced === 'name' || (forced === 'auto' && /^[A-Za-z][A-Za-z ,.'/-]*$/.test(q))) {
    return q ? { type: 'name', name: q.toUpperCase() } : { type: 'none' };
  }
  // A 5-character code could be a CAGE or a part number: look up both.
  if (forced === 'auto' && q) return { type: 'part', pn: q.toUpperCase(), alsoCage: /^[A-Z0-9]{5}$/i.test(q) };
  return { type: 'none' };
}
const LABEL = { nsn: 'NSN / NIIN', cage: 'CAGE code', part: 'Part number', name: 'Item name' };

// =====================================================================
// Search flows
// =====================================================================
const results = () => $('#results');

async function runSearch(d, { record = true } = {}) {
  if (d.error) { results().innerHTML = errCard(d); return; }
  if (d.type === 'none') return;
  if (record) addHistory(d);
  showView('search');
  results().innerHTML = '<div class="spinner"></div>';
  try {
    if (d.type === 'nsn') return await showItem(d.niin, d.fsc);
    if (d.type === 'cage') return await showCage(d.cage);
    if (d.type === 'part') return await showPart(d.pn, d.cage, d.alsoCage);
    if (d.type === 'name') return await showName(d.name, d.fsc);
    if (d.type === 'namelist') return await showNameItems(d.name, d.fsc, 0);
  } catch (e) { results().innerHTML = errCard(e); }
}

const UI_NAMES = { EA: 'Each', PR: 'Pair', BX: 'Box', PG: 'Package', PK: 'Pack', KT: 'Kit', SE: 'Set', RO: 'Roll', FT: 'Foot',
  YD: 'Yard', IN: 'Inch', GL: 'Gallon', QT: 'Quart', PT: 'Pint', LB: 'Pound', OZ: 'Ounce', CN: 'Can', BT: 'Bottle', TU: 'Tube',
  DZ: 'Dozen', HD: 'Hundred', TH: 'Thousand', AY: 'Assembly', CS: 'Case', SH: 'Sheet', BG: 'Bag', CO: 'Container', DR: 'Drum',
  JR: 'Jar', SP: 'Spool', CY: 'Cylinder', LG: 'Length', PD: 'Pad', BK: 'Book', CD: 'Card', CT: 'Carton', BD: 'Bundle', CB: 'Carboy' };
const money = (v) => (v == null || isNaN(Number(v)) ? '' : `$${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const nsnOf = (fsc, niin) => (fsc ? `${fsc}-${fmtNiin(niin)}` : fmtNiin(niin));

function ciicTile(code) {
  if (!code) return { cls: '', big: '—', sub: 'Not in data' };
  if (code === 'U') return { cls: 'ok', big: 'U', sub: 'Unclassified' };
  return { cls: 'warn', big: code, sub: 'Controlled item: check handling rules' };
}

async function showItem(niin, typedFsc) {
  const box = results();
  const r = await getOne('i', niin);
  if (!r) { box.innerHTML = emptyCard(`No record for NIIN ${fmtNiin(niin)} in this month's PUB LOG data.`); return; }
  r.f ||= typedFsc; // item names (with FSC) not imported yet: use the FSC that was typed or scanned
  const nsn = nsnOf(r.f, niin);
  const parts = r.r || [];
  const primary = parts[0];
  const ciic = ciicTile(r.c);
  const k = r.k || {};
  const codes = [['Source of supply', r.s], ['Acquisition advice (AAC)', r.a], ['Shelf life (SLC)', r.l],
    ['DEMIL', k.DMIL && (k.DMIL_INT_CD ? `${k.DMIL} (integrity ${k.DMIL_INT_CD})` : k.DMIL)], ['Hazmat indicator (HMIC)', k.HMIC],
    ['Precious metals (PMIC)', k.PMIC], ['Criticality', k.CRIT_CD], ['ESD / EMI sensitive', k.ESD_EMI],
    ['Schedule B', k.SCHEDULE_B], ['NIIN assigned', k.NIIN_ASGMT]].filter(([, v]) => v);
  const hazmat = k.HMIC && !['N', 'U'].includes(k.HMIC);

  box.innerHTML = `<div class="card hero">
    <div class="row"><span class="label">${r.f ? 'NSN' : 'NIIN'}</span><span class="badge free">PUB LOG</span></div>
    <div class="nsnbig"><span>${esc(nsn)}</span><button class="iconbtn" data-act="copy" aria-label="Copy NSN">⧉</button></div>
    ${r.n ? `<div class="itemname">${esc(r.n)}</div>` : ''}
    ${hazmat ? `<div class="notice">Hazardous material indicator ${esc(k.HMIC)}${k.HMIC === 'Y' ? ': an SDS applies' : ''}. Check handling and storage rules.</div>` : ''}
    ${r.x ? `<div class="notice">This NIIN was cancelled. Replaced by ${r.x.map((n) => `<button class="link" data-niin="${esc(n)}">${esc(fmtNiin(n))}</button>`).join(', ')}</div>` : ''}
    <div class="tiles">
      <div class="tile price"><div class="label">Price</div><div class="big">${esc(money(r.p) || '—')}</div>
        <div class="sub">${r.p != null ? (r.pv ? 'Varies by service' : 'per unit') : 'Not in data'}</div></div>
      <div class="tile"><div class="label">Unit of issue</div><div class="big">${esc(r.u || '—')}</div>
        <div class="sub">${r.u ? esc(UI_NAMES[r.u] || '') : 'Not in data'}</div></div>
      <div class="tile ${ciic.cls}"><div class="label">CIIC</div><div class="big">${esc(ciic.big)}</div>
        <div class="sub">${esc(ciic.sub)}</div></div>
    </div>
    <div class="tile wide"><div class="label">Part number</div>
      ${primary ? `<div class="big pn">${esc(primary[0])}</div>
        <div class="sub">CAGE <button class="link" data-cage="${esc(primary[1])}">${esc(primary[1])}</button>${parts.length > 1 ? ` · <button class="link" data-act="allparts">+${(r.rt || parts.length) - 1} more</button>` : ''}</div>`
      : '<div class="big">—</div><div class="sub">No part numbers in the published data</div>'}
    </div>
    <div class="btns"><button class="btn" data-act="save">${isSaved(niin) ? '★ Saved' : '☆ Save'}</button></div>
    <div class="details">
      ${parts.length ? `<details class="sec" data-t="PART"><summary><span>Part numbers &amp; manufacturers<span class="count">${r.rt || parts.length}</span></span></summary>
        ${parts.map(([pn, cage, rnvc, rncc]) => `<div class="prow"><span><b>${esc(pn)}</b>${rncc ? `<br><span class="sub">RNCC ${esc(rncc)} · RNVC ${esc(rnvc || '-')}</span>` : ''}</span>
          <button class="link" data-cage="${esc(cage)}">CAGE ${esc(cage)}</button></div>`).join('')}
        ${r.rt ? `<p class="sub">Showing ${parts.length} of ${r.rt}.</p>` : ''}</details>` : ''}
      ${r.m ? `<details class="sec"><summary><span>Management by service<span class="count">${r.m.length}</span></span></summary>
        <div class="tablewrap"><table class="mini"><thead><tr><th>Service</th><th>Price</th><th>UI</th><th>AAC</th><th>SOS</th></tr></thead><tbody>
        ${r.m.map(([moe, p, ui, aac, sos]) => `<tr><td>${esc(moe)}</td><td>${esc(money(p))}</td><td>${esc(ui)}</td><td>${esc(aac)}</td><td>${esc(sos)}</td></tr>`).join('')}
        </tbody></table></div></details>` : ''}
      ${codes.length ? `<details class="sec"><summary><span>Supply &amp; item codes</span></summary><dl class="kv">${codes.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></details>` : ''}
      ${r.ph ? `<details class="sec"><summary><span>Phrases<span class="count">${r.ph.length}</span></span></summary>${r.ph.map((p) => `<div class="prow"><span>${esc(p)}</span></div>`).join('')}</details>` : ''}
    </div>
  </div>`;
  $('[data-act=save]', box).onclick = (e) => { toggleSaved(niin, nsn, r.n); e.target.textContent = isSaved(niin) ? '★ Saved' : '☆ Save'; };
  $('[data-act=copy]', box).onclick = () => navigator.clipboard?.writeText(nsn).then(() => toast(`${nsn} copied`));
  const all = $('[data-act=allparts]', box);
  if (all) all.onclick = () => { const d = $('details[data-t="PART"]', box); d.open = true; d.scrollIntoView({ behavior: 'smooth' }); };
}

function cageCard(code, c) {
  return `<div class="card">
    <div class="row"><span class="nsn">CAGE ${esc(code)}</span><span class="badge free">PUB LOG</span></div>
    <h3>${esc(c.n || 'Company')}</h3>
    ${c.a ? `<p class="sub">${esc(c.a)}</p>` : ''}
    ${c.t ? `<p class="sub">Phone ${esc(c.t)}</p>` : ''}
    ${c.s ? `<p class="sub">Status ${esc(c.s)}</p>` : ''}
  </div>`;
}

async function showCage(code) {
  const c = await getOne('c', code);
  results().innerHTML = c ? cageCard(code, c) : emptyCard(`No company with CAGE ${code} in this month's PUB LOG data.`);
}

async function showPart(pn, cage, alsoCage) {
  const box = results();
  const m = await getManifest();
  const key = pn.replace(/[^A-Z0-9]/g, '');
  if (!key) { box.innerHTML = ''; return; }
  const [cageRec, exactRes] = await Promise.all([
    alsoCage ? getOne('c', pn).catch(() => null) : null,
    m.counts.parts ? scan('p', key, { limit: 300 }) : { rows: [] },
  ]);
  let res = exactRes, exact = true;
  if (!res.rows.length && key.length >= 3 && m.counts.parts) { res = await scan('p', key, { prefix: true, limit: 100 }); exact = false; }
  let rows = res.rows.map(([, v]) => JSON.parse(v));
  let cageIgnored = false;
  if (cage) {
    const under = rows.filter((r) => r[1] === cage);
    if (under.length) rows = under; else cageIgnored = rows.length > 0;
  }
  const head = !m.counts.parts ? 'Part number data is not in the published data yet.'
    : rows.length ? (exact ? `${rows.length}${res.more ? '+' : ''} match${rows.length === 1 ? '' : 'es'}` : 'No exact match. Part numbers starting with this:') : 'No matches.';
  box.innerHTML = `${cageRec ? cageCard(pn, cageRec) : ''}
    <div class="card"><div class="row"><h3>Part ${esc(pn)}</h3><span class="badge free">PUB LOG</span></div>
    ${cageIgnored ? `<div class="notice">Nothing under CAGE ${esc(cage)}. Showing this part number from every CAGE.</div>` : ''}
    <p class="sub">${cage && !cageIgnored ? `CAGE ${esc(cage)} · ` : ''}${head}</p>
    ${partList(rows)}</div>`;
  fillNames(box);
}

function partList(rows) {
  if (!rows.length) return '';
  return '<div class="list">' + rows.map(([pn, cage, niin]) => `<button class="item" data-niin="${esc(niin)}">
    <span><span class="t" data-name="${esc(niin)}">Item</span><br>
    <span class="sub nsn" data-nsn="${esc(niin)}">${esc(fmtNiin(niin))}</span><br>
    <span class="sub">P/N ${esc(pn)} · CAGE ${esc(cage)}</span></span><span>›</span></button>`).join('') + '</div>';
}

/** Fills in item names and NSNs for the first rows of a result list. */
async function fillNames(box, max = 10) {
  const niins = [...new Set($$('[data-name]', box).map((el) => el.dataset.name))].slice(0, max);
  await Promise.all(niins.map(async (n) => {
    const r = await getOne('i', n).catch(() => null);
    if (!r) return;
    $$(`[data-name="${n}"]`, box).forEach((el) => (el.textContent = r.n || 'Item'));
    $$(`[data-nsn="${n}"]`, box).forEach((el) => (el.textContent = nsnOf(r.f, n)));
  }));
}

async function showName(text, fsc) {
  const box = results();
  const names = await getNames();
  if (!names.length) { box.innerHTML = emptyCard('Item-name data is not in the published data yet.'); return; }
  const terms = text.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  const hits = names.filter(([n]) => {
    const words = n.split(/[^A-Z0-9]+/);
    return terms.every((t) => words.some((w) => w.startsWith(t)));
  }).sort((a, b) => b[1] - a[1]);
  if (hits.length === 1) return showNameItems(hits[0][0], fsc, 0);
  box.innerHTML = `<div class="card"><div class="row"><h3>${esc(text)}</h3><span class="badge free">PUB LOG</span></div>
    <p class="sub">${hits.length ? `${hits.length.toLocaleString()} item name${hits.length === 1 ? '' : 's'} match. Pick one:` : 'No item names match.'}</p></div>
    <div class="list">${hits.slice(0, 100).map(([n, c]) => `<button class="item" data-itemname="${esc(n)}">
      <span><span class="t">${esc(n)}</span><br><span class="sub">${c.toLocaleString()} NSN${c === 1 ? '' : 's'}</span></span><span>›</span></button>`).join('')}</div>
    ${hits.length > 100 ? '<p class="sub">Showing the 100 most common. Add another word to narrow it down.</p>' : ''}`;
  $$('[data-itemname]', box).forEach((b) => (b.onclick = () => runSearch({ type: 'namelist', name: b.dataset.itemname, fsc }, { record: false })));
}

async function showNameItems(name, fsc, page) {
  const box = results();
  const { rows } = await scan('n', name, { limit: 50, maxChunks: 8 });
  let nsns = rows.flatMap(([, v]) => v.split(','));
  if (fsc) nsns = nsns.filter((x) => x.startsWith(fsc));
  const per = 50, list = nsns.slice(page * per, page * per + per);
  box.innerHTML = `<div class="card"><div class="row"><h3>${esc(name)}</h3><span class="badge free">PUB LOG</span></div>
    <p class="sub">${nsns.length.toLocaleString()} NSN${nsns.length === 1 ? '' : 's'}${fsc ? ` in FSC ${esc(fsc)}` : ''}${nsns.length > per ? ` · page ${page + 1}` : ''}</p></div>
    <div class="list">${list.map((x) => { const niin = x.slice(-9); return `<button class="item" data-niin="${esc(niin)}">
      <span><span class="t nsn">${esc(nsnOf(x.length === 13 ? x.slice(0, 4) : '', niin))}</span></span><span>›</span></button>`; }).join('') || '<div class="empty">None found.</div>'}</div>
    <div class="btns">${page > 0 ? '<button class="btn" data-pg="-1">‹ Previous</button>' : ''}${(page + 1) * per < nsns.length ? '<button class="btn" data-pg="1">Next page ›</button>' : ''}</div>`;
  $$('[data-pg]', box).forEach((b) => (b.onclick = () => { showNameItems(name, fsc, page + Number(b.dataset.pg)).catch((e) => (box.innerHTML = errCard(e))); window.scrollTo(0, 0); }));
}

// =====================================================================
// Render helpers
// =====================================================================
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtNiin = (n) => (/^\d{9}$/.test(n) ? `${n.slice(0, 2)}-${n.slice(2, 5)}-${n.slice(5)}` : n);
const emptyCard = (m) => `<div class="card"><p class="sub">${esc(m)}</p></div>`;
const errCard = (e) => `<div class="card"><p class="err">${esc(e.message || e.error || 'Something went wrong.')}</p></div>`;
let toastTimer;
function toast(m) {
  const t = $('#toast'); t.textContent = m; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

// =====================================================================
// History & saved
// =====================================================================
function addHistory(d) {
  const h = store.get('history', []).filter((x) => JSON.stringify(x.d) !== JSON.stringify(d));
  h.unshift({ d, at: Date.now() });
  store.set('history', h.slice(0, 100));
}
function describe(d) {
  if (d.type === 'nsn') return [fmtNiin(d.niin), 'NSN / NIIN'];
  if (d.type === 'cage') return [d.cage, 'CAGE'];
  if (d.type === 'part') return [d.pn, `Part #${d.cage ? ' · CAGE ' + d.cage : ''}`];
  return [d.name, `Item name${d.fsc ? ' · FSC ' + d.fsc : ''}`];
}
function renderHistory() {
  const h = store.get('history', []);
  $('#historyList').innerHTML = h.length ? '<div class="list">' + h.map((x, i) => {
    const [t, s] = describe(x.d);
    return `<button class="item" data-h="${i}"><span><span class="t">${esc(t)}</span><br><span class="sub">${esc(s)} · ${new Date(x.at).toLocaleDateString()}</span></span><span>›</span></button>`;
  }).join('') + '</div>' : '<div class="empty">No searches yet.</div>';
  $$('[data-h]').forEach((b) => (b.onclick = () => runSearch(h[b.dataset.h].d, { record: false })));
}
const isSaved = (niin) => store.get('saved', []).some((s) => s.niin === niin);
function toggleSaved(niin, nsn, name) {
  let s = store.get('saved', []);
  s = isSaved(niin) ? s.filter((x) => x.niin !== niin) : [{ niin, nsn, name }, ...s];
  store.set('saved', s);
  toast(isSaved(niin) ? 'Saved' : 'Removed');
}
function renderSaved() {
  const s = store.get('saved', []);
  $('#savedList').innerHTML = s.length ? '<div class="list">' + s.map((x) =>
    `<button class="item" data-niin="${esc(x.niin)}"><span><span class="t">${esc(x.name || 'Item')}</span><br><span class="sub nsn">${esc(x.nsn)}</span></span><span>›</span></button>`).join('') + '</div>'
    : '<div class="empty">Tap ☆ Save on an item to keep it here.</div>';
}

// =====================================================================
// Data status
// =====================================================================
// DLA posts a new PUB LOG release on the first business day of each month.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
async function refreshStatus() {
  const bar = $('#dataBar');
  try {
    const m = await getManifest();
    const when = new Date(m.importedAt || m.builtAt);
    const now = new Date();
    const behind = (now.getFullYear() - when.getFullYear()) * 12 + now.getMonth() - when.getMonth();
    // A newer release is out once we're in a later month (giving DLA until the 2nd to post it).
    const newer = behind > 1 || (behind === 1 && now.getDate() >= 2);
    const label = `${MONTHS[when.getMonth()]} ${when.getFullYear()}`;
    bar.className = 'databar' + (newer ? ' warn' : '');
    bar.textContent = newer ? `PUB LOG data from ${label} · a newer monthly release is out` : `DLA PUB LOG data · ${label} release`;
    const note = $('#updateNote');
    note.classList.toggle('hidden', !newer);
    if (newer) {
      note.innerHTML = `<b>Time to update the data.</b> This app has the ${esc(label)} PUB LOG data, and DLA has posted a newer
        release. Results can still be used, but prices and status may have changed. Let whoever runs this app know: they download
        the four PUB LOG zips and run <code>npm run monthly</code>.`;
    }
    const missing = [['items', 'item names'], ['parts', 'part numbers'], ['cages', 'CAGE companies']].filter(([k]) => !m.counts[k] || (k === 'items' && !m.counts.names)).map(([, l]) => l);
    const next = new Date(when.getFullYear(), when.getMonth() + 1, 1);
    $('#dataInfo').textContent = `${m.counts.items.toLocaleString()} items, ${m.counts.parts.toLocaleString()} part numbers, ${m.counts.cages.toLocaleString()} CAGE codes. `
      + `Imported ${when.toLocaleDateString()}. Next DLA release: ${MONTHS[next.getMonth()]} ${next.getFullYear()}.`
      + `${missing.length ? ` Not included yet: ${missing.join(', ')}.` : ''}`;
  } catch (e) {
    bar.className = 'databar warn';
    bar.textContent = e.message;
    $('#dataInfo').textContent = e.message;
  }
}
$('#dataBar').onclick = () => showView('about');

function showView(name) {
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
  if (name === 'history') renderHistory();
  if (name === 'saved') renderSaved();
  window.scrollTo(0, 0);
}

// =====================================================================
// Form
// =====================================================================
function updateForm() {
  const d = detect($('#q').value, state.type);
  const t = state.type === 'auto' ? d.type : state.type;
  $('#fsc').classList.toggle('hidden', t !== 'name');
  const v = $('#q').value.trim();
  const partialNsn = state.type === 'auto' && d.type === 'part' && /^\d{4}-[\d-]*$/.test(v);
  $('#detected').textContent = partialNsn ? 'Keep typing the NSN, or pick one from the list.'
    : v && state.type === 'auto' && LABEL[d.type] ? `Searching as: ${LABEL[d.type]}${d.alsoCage ? ' and CAGE code' : ''}` : '';
}
function setType(t) {
  state.type = t;
  $$('.chip').forEach((x) => x.classList.toggle('active', x.dataset.type === t));
  updateForm();
}
$$('.chip').forEach((c) => (c.onclick = () => { setType(c.dataset.type); $('#q').focus(); }));
$('#q').addEventListener('input', updateForm);

// =====================================================================
// Suggestions while typing
// =====================================================================
// Each suggestion comes from one small data chunk, usually already downloaded
// for the previous keystroke, so this adds little data use.
let sugSeq = 0, sugTimer = 0, sugItems = [];
function hideSuggest() { sugSeq++; const b = $('#suggest'); b.hidden = true; b.innerHTML = ''; sugItems = []; }
$('#q').addEventListener('input', () => { clearTimeout(sugTimer); sugTimer = setTimeout(suggest, 180); });
$('#q').addEventListener('focus', () => { if ($('#q').value.trim()) suggest(); });
$('#q').addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== $('#q')) hideSuggest(); }, 150));
$('#q').addEventListener('keydown', (e) => { if (e.key === 'Escape') hideSuggest(); });
// Act on pointerdown so the keyboard closing doesn't swallow the tap.
$('#suggest').addEventListener('pointerdown', (e) => e.preventDefault());
$('#suggest').addEventListener('click', (e) => {
  const b = e.target.closest('[data-s]');
  if (!b) return;
  const s = sugItems[b.dataset.s];
  hideSuggest(); $('#q').blur(); $('#scanInfo').innerHTML = '';
  if (s.kind === 'nsn' || s.kind === 'part') { $('#q').value = s.kind === 'nsn' ? s.label : s.pn; runSearch({ type: 'nsn', niin: s.niin, ...(s.fsc ? { fsc: s.fsc } : {}) }); }
  else if (s.kind === 'cage') { $('#q').value = s.cage; runSearch({ type: 'cage', cage: s.cage }); }
  else if (s.kind === 'name') { $('#q').value = s.name; runSearch({ type: 'namelist', name: s.name }); }
});

async function suggest() {
  const seq = ++sugSeq;
  const raw = $('#q').value.trim();
  let list = [];
  try { list = raw ? await suggestionsFor(raw, state.type) : []; } catch { list = []; }
  if (seq !== sugSeq || document.activeElement !== $('#q')) return;
  const box = $('#suggest');
  sugItems = list;
  box.hidden = !list.length;
  box.innerHTML = list.map((s, i) => `<button type="button" role="option" data-s="${i}"><span class="tag">${esc(s.tag)}</span>
    <span class="s1${s.mono ? ' mono' : ''}">${esc(s.label)}</span>${s.sub ? `<span class="s2">${esc(s.sub)}</span>` : ''}</button>`).join('');
}

async function suggestionsFor(raw, type) {
  const m = await getManifest();
  const out = [];
  const any = type === 'auto';
  const up = raw.toUpperCase();
  const digits = raw.replace(/[\s-]/g, '');

  // NSN / NIIN: "5980-01-17..." or "01178..."
  if ((any || type === 'nsn') && /^\d{4,13}$/.test(digits)) {
    let fsc = '', niin = digits;
    if (digits.length > 9 || /^\d{4}-/.test(raw)) { fsc = digits.slice(0, 4); niin = digits.slice(4); }
    // With an FSC typed, wait for 6 NIIN digits (about 1,000 NIINs, one or two
    // chunks) so the FSC filter has a short list to search.
    if (niin.length >= (fsc ? 6 : 4)) {
      const { rows } = await scan('i', niin, { prefix: true, limit: fsc ? 2000 : 6, maxChunks: 3 });
      for (const [k, v] of rows) {
        const r = JSON.parse(v);
        if (fsc && r.f && r.f !== fsc) continue;
        out.push({ kind: 'nsn', tag: 'NSN', niin: k, fsc: r.f || fsc, label: nsnOf(r.f || fsc, k), sub: r.n || '', mono: true });
        if (out.length >= 6) break;
      }
    }
  }
  // CAGE code (exact)
  if ((any || type === 'cage') && /^[A-Z0-9]{5}$/.test(up)) {
    const c = await getOne('c', up).catch(() => null);
    if (c) out.unshift({ kind: 'cage', tag: 'CAGE', cage: up, label: c.n || `CAGE ${up}`, sub: `CAGE ${up}${c.a ? ' · ' + c.a : ''}` });
  }
  // Part numbers starting with what was typed (not for plain words in Auto)
  const key = up.replace(/[^A-Z0-9]/g, '');
  if ((type === 'part' || (any && /\d/.test(up))) && key.length >= 3 && m.counts.parts && out.length < 8) {
    const { rows } = await scan('p', key, { prefix: true, limit: 8 - out.length, maxChunks: 2 });
    for (const [, v] of rows) {
      const [pn, cage, niin] = JSON.parse(v);
      out.push({ kind: 'part', tag: 'Part #', pn, niin, label: pn, sub: `CAGE ${cage} · NIIN ${fmtNiin(niin)}` });
    }
  }
  // Item names
  if ((any || type === 'name') && /^[A-Za-z][A-Za-z ,.'/-]{2,}$/.test(raw) && m.counts.names) {
    const terms = up.split(/[^A-Z0-9]+/).filter(Boolean);
    const names = await getNames();
    const hits = [];
    for (const [n, c] of names) {
      const words = n.split(/[^A-Z0-9]+/);
      if (terms.every((t) => words.some((w) => w.startsWith(t)))) hits.push([n, c]);
    }
    hits.sort((a, b) => b[1] - a[1]);
    for (const [n, c] of hits.slice(0, 8 - out.length)) out.push({ kind: 'name', tag: 'Name', name: n, label: n, sub: `${c.toLocaleString()} NSN${c === 1 ? '' : 's'}` });
  }
  return out.slice(0, 8);
}
$('#searchForm').onsubmit = (e) => {
  e.preventDefault();
  hideSuggest();
  $('#scanInfo').innerHTML = '';
  $('#q').blur();
  const d = detect($('#q').value, state.type);
  if (d.type === 'name' && /^\d{4}$/.test($('#fsc').value.trim())) d.fsc = $('#fsc').value.trim();
  runSearch(d);
};

// =====================================================================
// Barcode scanning
// =====================================================================
$('#scanBtn').onclick = async () => {
  hideSuggest();
  const r = await openScanner();
  if (r?.image) readPhoto(r.image);
  else if (r) handleScan(r);
};
$('#scanText').addEventListener('pointerdown', warmUpOcr);

// =====================================================================
// Reading printed text (OCR)
// =====================================================================
async function readPhoto(image) {
  showView('search');
  results().innerHTML = '';
  $('#q').value = ''; updateForm();
  const info = $('#scanInfo');
  const url = URL.createObjectURL(image);
  info.innerHTML = `<div class="card">
    <div class="row"><h3>Reading the label…</h3><span class="badge free">On this phone</span></div>
    <img class="ocrthumb" src="${url}" alt="">
    <p class="sub" id="ocrStatus">Starting…</p>
    <div class="progress"><span id="ocrBar"></span></div></div>`;
  const status = (m) => {
    const label = { 'loading tesseract core': 'Loading text reader (first time only)…', 'loading language traineddata': 'Loading text reader (first time only)…',
      'initializing api': 'Starting text reader…', 'recognizing text': 'Reading text…' }[m.status];
    if (label && $('#ocrStatus')) $('#ocrStatus').textContent = label;
    if ($('#ocrBar') && m.status === 'recognizing text') $('#ocrBar').style.width = `${Math.round((m.progress || 0) * 100)}%`;
  };
  let found;
  try { found = await readCodes(image, status); } catch {
    info.innerHTML = `<div class="card"><p class="err">Couldn't read text from that photo${navigator.onLine ? '' : ' (the text reader needs one download while online)'}.</p></div>`;
    return;
  }
  if ($('#ocrStatus')) $('#ocrStatus').textContent = 'Checking what was found against PUB LOG…';
  const checked = await checkCodes(found);
  renderOcr(found, checked, url);
}

/** Looks up each code found in the photo; keeps the ones that exist in PUB LOG. */
async function checkCodes({ nsns, parts, cages, tokens }) {
  const out = [];
  const tryNsn = async (d) => {
    const niin = d.slice(-9), fsc = d.length === 13 ? d.slice(0, 4) : '';
    const r = await getOne('i', niin).catch(() => null);
    if (r && (!fsc || !r.f || r.f === fsc)) out.push({ kind: 'nsn', niin, label: nsnOf(r.f || fsc, niin), sub: r.n || '' });
  };
  const tryPart = async (pn, labelled) => {
    const key = pn.replace(/[^A-Z0-9]/g, '');
    if (key.length < 3) return;
    const { rows } = await scan('p', key, { limit: 20 }).catch(() => ({ rows: [] }));
    const niins = [...new Set(rows.map(([, v]) => JSON.parse(v)[2]))];
    if (niins.length) out.push({ kind: 'part', pn, labelled, niins, label: pn, sub: `Part number · ${niins.length} NSN${niins.length === 1 ? '' : 's'}` });
  };
  const tryCage = async (code) => {
    const c = await getOne('c', code).catch(() => null);
    if (c) out.push({ kind: 'cage', cage: code, label: c.n || code, sub: `CAGE ${code}` });
  };
  await Promise.all([...nsns.slice(0, 6).map(tryNsn), ...parts.slice(0, 6).map((p) => tryPart(p, true)), ...cages.slice(0, 4).map(tryCage),
    ...tokens.slice(0, 12).map((t) => tryPart(t, false))]);
  const order = { nsn: 0, part: 1, cage: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind] || (b.labelled ? 1 : 0) - (a.labelled ? 1 : 0));
}

function renderOcr(found, checked, url) {
  const info = $('#scanInfo');
  const nsnHits = checked.filter((c) => c.kind === 'nsn');
  const lines = found.text.split('\n').map((l) => l.trim()).filter((l) => l.length > 1);
  info.innerHTML = `<div class="card">
    <div class="row"><h3>From the photo</h3><span class="badge free">On this phone</span></div>
    <img class="ocrthumb" src="${url}" alt="">
    ${checked.length ? `<p class="sub">Found in PUB LOG. Tap one:</p><div class="list">${checked.map((c, i) => `<button class="item" data-ocr="${i}">
      <span><span class="t ${c.kind === 'nsn' ? 'nsn' : ''}">${esc(c.label)}</span><br><span class="sub">${esc(c.sub)}</span></span><span>›</span></button>`).join('')}</div>`
      : `<p class="sub">${lines.length ? 'No NSN, part number or CAGE code from this photo matched PUB LOG. Tap a line below to search it, or try a closer, flatter, well-lit photo.' : 'No text found. Try closer, flat and well lit.'}</p>`}
    ${lines.length ? `<details class="sec"${checked.length ? '' : ' open'}><summary><span>Text read from the photo<span class="count">${lines.length}</span></span></summary>
      <div class="ocrtext">${lines.map((l, i) => `<button type="button" data-line="${i}">${esc(l)}</button>`).join('')}</div></details>` : ''}
  </div>`;
  $$('[data-ocr]', info).forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const c = checked[b.dataset.ocr];
    if (c.kind === 'nsn') { $('#q').value = c.label; runSearch({ type: 'nsn', niin: c.niin }); }
    else if (c.kind === 'cage') { $('#q').value = c.cage; runSearch({ type: 'cage', cage: c.cage }); }
    else { setType('part'); $('#q').value = c.pn; runSearch({ type: 'part', pn: c.pn.toUpperCase() }); }
  }));
  $$('[data-line]', info).forEach((b) => (b.onclick = () => {
    setType('auto'); $('#q').value = lines[b.dataset.line]; updateForm(); $('#q').focus(); window.scrollTo(0, 0);
  }));
  // One clear NSN: open it straight away, like a barcode scan.
  if (nsnHits.length === 1) { $('#q').value = nsnHits[0].label; runSearch({ type: 'nsn', niin: nsnHits[0].niin }); }
}

$('#scanBtn').addEventListener('pointerdown', warmUp, { once: true });

function handleScan({ rawValue, format }) {
  const p = parseScan(rawValue);
  const info = $('#scanInfo');
  const found = [
    p.niin && ['NSN', p.fsc ? `${p.fsc}-${fmtNiin(p.niin)}` : fmtNiin(p.niin)],
    p.cage && ['CAGE', p.cage],
    p.pn && (p.niin || p.cage) && ['Part #', p.pn],
    p.serial && ['Serial', p.serial],
  ].filter(Boolean);
  info.innerHTML = `<div class="card">
    <div class="row"><h3>Scanned</h3><span class="badge free">${esc(formatName(format))}</span></div>
    ${found.length ? '<dl class="kv">' + found.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('') + '</dl>' : ''}
    <div class="scanraw">${esc(rawValue.replace(/[\x00-\x1f]/g, '·'))}</div>
    <div class="btns" id="scanActions"></div></div>`;
  const actions = $('#scanActions', info);
  const action = (label, fn) => {
    const b = document.createElement('button');
    b.className = 'btn'; b.type = 'button'; b.textContent = label; b.onclick = fn;
    actions.append(b);
  };
  const searchPart = () => {
    setType('part'); $('#q').value = p.pn; updateForm();
    runSearch({ type: 'part', pn: p.pn.toUpperCase(), ...(p.cage ? { cage: p.cage } : {}), alsoCage: !!p.maybeCage });
  };
  if (p.niin) {
    setType('auto'); $('#q').value = found[0][1]; updateForm();
    if (p.pn) action(`Look up part ${p.pn} instead`, searchPart);
    runSearch({ type: 'nsn', niin: p.niin, ...(p.fsc ? { fsc: p.fsc } : {}) });
  } else if (p.pn) {
    searchPart();
    if (p.cage) action(`Look up CAGE ${p.cage}`, () => runSearch({ type: 'cage', cage: p.cage }));
  } else if (p.cage) {
    runSearch({ type: 'cage', cage: p.cage });
  }
  if (!actions.children.length) actions.remove();
}

// =====================================================================
// Wiring
// =====================================================================
$$('.tab').forEach((t) => (t.onclick = () => showView(t.dataset.view)));
document.addEventListener('click', (e) => {
  const n = e.target.closest('[data-niin]');
  const c = e.target.closest('[data-cage]');
  if (c) runSearch({ type: 'cage', cage: c.dataset.cage });
  else if (n) runSearch({ type: 'nsn', niin: n.dataset.niin });
});
$('#clearHistory').onclick = () => { store.set('history', []); renderHistory(); };

refreshStatus();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
