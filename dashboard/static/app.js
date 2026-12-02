// Main dashboard page.
const S = {d: null, moves: {}, tag: 'All', tone: 'all', q: ''};
const TAGS = ['All', 'Deal', 'Probe / legal', 'Leadership', 'Analyst', 'Results / guidance', 'Rules / approvals', 'Other'];
const $ = id => document.getElementById(id);

timeframe($('tf'), () => load());
$('theme').onclick = toggleTheme;
$('refresh').onclick = () => load(true);
searchBox($('q'), $('qs'), sym => location.href = stockHref(sym));
searchBox($('add'), $('adds'), async sym => {
  try { await api('/api/watchlist/' + encodeURIComponent(sym), {method: 'POST'}); toast(sym + ' added to your watchlist'); load(); }
  catch (e) { toast(e.message, 4000); }
});
$('fq').addEventListener('input', e => { S.q = e.target.value.toLowerCase(); drawFeed(); });

$('tagF').innerHTML = TAGS.map(t => `<button class="fchip ${t === 'All' ? 'on' : ''}" data-t="${esc(t)}">${esc(t)}</button>`).join('');
$('tagF').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.tag = b.dataset.t;
  $('tagF').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); drawFeed(); };
$('toneF').innerHTML = [['all', 'Any tone'], ['p', '● Positive'], ['n', '● Negative']].map(([k, l]) =>
  `<button class="fchip ${k === 'all' ? 'on' : ''}" data-k="${k}"><span class="${k === 'p' ? 'up' : k === 'n' ? 'down' : ''}">${l}</span></button>`).join('');
$('toneF').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.tone = b.dataset.k;
  $('toneF').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); drawFeed(); };

let loadSeq = 0, staleT = null;
async function load(force) {
  const seq = ++loadSeq, days = getDays();
  clearTimeout(staleT);
  // First paint from the copy this browser saved last time (2026-12-01), then the server's answer replaces it.
  const saved = !force && (!S.d || S.d.days !== days) ? lsJSON('ov:' + days) : null;
  if (saved && saved.days === days) { S.d = saved; S.moves = {}; S.updating = true; drawAll(); }
  else if (!S.d || S.d.days !== days) {
    document.body.classList.add('busy');
    $('busy').textContent = `Loading ${TF_WORDS[days]}…`;
  }
  loadInsiders(days, seq);
  if (!saved) $('status').textContent = S.d ? `Updating to ${TF_WORDS[days]}…` : 'Loading the latest data…';
  try {
    const d = await api('/api/overview?days=' + days + (force ? '&fresh=1' : ''));
    if (seq !== loadSeq) return;
    S.d = d; S.moves = {}; S.updating = d.age_s > 120;
    drawAll();
    lsSaveJSON('ov:' + days, d);
    if (S.updating) staleT = setTimeout(() => load(), 15000);   // an old copy: the server is rebuilding it now
    drawSparks(days, seq);
    fillMoves(d, seq);
    fillEarnings(d, seq);
  } catch (e) {
    $('status').innerHTML = `<span class="err">Couldn't load: ${esc(e.message)}</span>`;
  } finally {
    if (seq === loadSeq) document.body.classList.remove('busy');
  }
}

const refOf = m => (m && m.price != null && m.chg != null ? m.price / (1 + m.chg) : '');
function statusLine() {
  const d = S.d; if (!d) return;
  const t = new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit'}).format(new Date(d.updated));
  const ses = LQ.session || (d.open ? 'open' : 'closed');
  const px = lqLive() ? pxWords(ses) : (d.open ? 'prices delayed ~15 min' : 'as of ' + dayLabel(d.last) + ' close');
  $('dot').className = 'dot' + (ses === 'open' ? ' open' : '');
  if (document.body.classList.contains('busy')) return;     // "Updating to 30 days…" stays until the new window is in
  $('status').textContent = `${SESSION_WORD[ses] || 'Market closed'} · ${px} · lists updated ${t} ET` + (S.updating ? ' · updating…' : '');
}
LQ.listeners.push(statusLine);

function drawAll() {
  const d = S.d, w = TF_WORDS[d.days];
  statusLine();
  $('idx').innerHTML = d.indexes.map(m => `<a class="tile" href="${stockHref(m.sym)}"><div class="t"><span>${esc(m.sym)}</span><span>${w}</span></div>
    <div class="v num" data-lp="${esc(m.sym)}">${money(m.price)}</div><div class="tc" data-lw="${esc(m.sym)}" data-ref="${refOf(m)}" data-nd="2">${chg(m.chg, 2)}</div><svg class="spark" data-spark="${esc(m.sym)}"></svg></a>`).join('');
  drawTape(d);
  rememberAbout([...d.watch, ...d.gainers, ...d.losers, ...d.up, ...d.down, ...d.earnings]);
  $('watchSub').textContent = `Change and expected move over ${w}`;
  $('gainSub').textContent = $('loseSub').textContent = `Over ${w} · companies over $5 with $50M+ traded a day`;
  drawWatch(); drawLean('upL', d.up, true); drawLean('downL', d.down, false);
  drawMovers('gainB', d.gainers); drawMovers('loseB', d.losers);
  drawFeed(); drawEarn();
  ['watchT', 'gainT', 'loseT', 'earnT'].forEach(id => { const t = $(id); if (!t._s) { sortable(t); t._s = 1; } });
  // live prices: the tiles and the watchlist are streamed first, the other lists after them
  lqSet([...d.indexes, ...d.watch].map(m => m.sym), [...d.gainers, ...d.losers, ...d.up, ...d.down, ...d.earnings].map(m => m.sym));
  lqApply();
  lqPoll();
}

function drawWatch() {
  const rows = S.d.watch;
  if (!rows.length) { $('watchB').innerHTML = '<tr><td colspan="7" class="empty">Your watchlist is empty. Add a stock with the box above.</td></tr>'; return; }
  $('watchB').innerHTML = rows.map(m => `<tr>
    <td data-about="${esc(m.sym)}"><div class="sym">${symLink(m.sym)}</div><div class="nm">${esc(m.name)}</div></td>
    <td class="r num" data-v="${m.price ?? ''}" data-lp="${esc(m.sym)}">${money(m.price)}</td>
    <td class="r" data-v="${m.chg ?? ''}" data-lw="${esc(m.sym)}" data-ref="${refOf(m)}">${chg(m.chg)}</td>
    <td class="r" data-em="${esc(m.sym)}"><div class="skel" style="width:70px;margin:0 0 0 auto"></div></td>
    <td class="r" data-v="${m.score ?? ''}">${m.fund ? '<span class="faint" title="Funds are not scored">fund</span>' : scoreBadge(m.score, m.why)}</td>
    <td>${m.latest ? `<a class="head" href="${esc(m.latest.url)}" target="_blank" rel="noopener" title="${esc(m.latest.headline)}">${esc(m.latest.headline)}</a><div class="rng">${when(m.latest.time)}</div>` : '<span class="faint">No headlines in this window</span>'}</td>
    <td class="r"><button class="x" title="Remove from watchlist" data-rm="${esc(m.sym)}">×</button></td></tr>`).join('');
  $('watchB').querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
    await api('/api/watchlist/' + encodeURIComponent(b.dataset.rm), {method: 'DELETE'}); toast(b.dataset.rm + ' removed'); load();
  });
}

function drawLean(id, rows, isUp) {
  if (!rows.length) { $(id).innerHTML = `<div class="empty">No stock has a lean of ${isUp ? '+2 or more' : '−2 or less'} in this window.</div>`; return; }
  $(id).innerHTML = rows.map(m => `<div class="lean-row">
    <div>${scoreBadge(m.score, m.why)}</div>
    <div><div data-about="${esc(m.sym)}"><span class="sym">${symLink(m.sym)}</span> <span class="nm">${esc(m.name)}</span></div>
      <div class="why">${m.why.map(x => `<span class="chip">${esc(x)}</span>`).join('')}</div></div>
    <div class="right"><div><span data-lp="${esc(m.sym)}">${money(m.price)}</span> <span data-lw="${esc(m.sym)}" data-ref="${refOf(m)}">${chg(m.chg)}</span></div>
      <div class="rng" data-lean="${esc(m.sym)}" data-dir="${isUp ? 1 : -1}">expected move…</div></div></div>`).join('');
}

function drawMovers(id, rows) {
  $(id).innerHTML = rows.map(m => `<tr>
    <td data-about="${esc(m.sym)}"><div class="sym">${symLink(m.sym)}</div><div class="nm">${esc(m.name)}</div></td>
    <td class="r num" data-v="${m.price}" data-lp="${esc(m.sym)}">${money(m.price)}</td>
    <td class="r" data-v="${m.chg}" data-lw="${esc(m.sym)}" data-ref="${refOf(m)}">${chg(m.chg)}</td>
    <td class="r" data-em="${esc(m.sym)}"><div class="skel" style="width:70px;margin:0 0 0 auto"></div></td>
    <td class="r num" data-v="${m.dv20}">${compact(m.dv20)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No data.</td></tr>';
}

function drawFeed() {
  const d = S.d; if (!d) return;
  const cut = Date.parse(d.news_from) > Date.parse(d.since) + 864e5;
  $('feedSub').textContent = `${TF_WORDS[d.days]} since ${when(d.since)} ET · ${d.feed.length} biggest of ${d.news_count} scanned`
    + (cut ? ` · the news archive starts ${when(d.news_from)}` : '');
  const items = d.feed.filter(n => (S.tag === 'All' || n.tag === S.tag)
    && (S.tone === 'all' || (S.tone === 'p' ? n.tone > 0 : n.tone < 0))
    && (!S.q || n.headline.toLowerCase().includes(S.q) || n.symbols.join(' ').toLowerCase().includes(S.q)));
  $('feed').innerHTML = items.map(n => `<div class="feed-item">
    <div class="time">${when(n.time)}</div>
    <div><div class="h"><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.headline)}</a></div>
      <div class="meta"><span class="tag">${esc(n.tag)}</span>${n.stocks.map(s => `<a class="schip" href="${stockHref(s.sym)}">${esc(s.sym)} <span class="${s.chg > 0 ? 'up' : s.chg < 0 ? 'down' : ''}">${pctTxt(s.chg)}</span></a>`).join('')}</div></div></div>`).join('')
    || '<div class="empty">No headlines match these filters.</div>';
}

function drawEarn() {
  const rows = S.d.earnings;
  $('earnB').innerHTML = rows.map(r => `<tr>
    <td class="num" data-v="${Date.parse(r.date)}">${dayLabel(r.date)}</td>
    <td data-about="${esc(r.sym)}"><div class="sym">${symLink(r.sym)}</div><div class="nm"><span data-lp="${esc(r.sym)}">${money(r.price)}</span> ${r.chg != null ? `<span data-lw="${esc(r.sym)}" data-ref="${refOf(r)}">${chg(r.chg)}</span>` : ''}</div></td>
    <td class="r" data-earn="${esc(r.sym)}"><div class="skel" style="width:70px;margin:0 0 0 auto"></div></td></tr>`).join('')
    || '<tr><td colspan="3" class="empty">Earnings dates are still loading (first run of the day takes about a minute). Refresh shortly.</td></tr>';
}

async function fillMoves(d, seq) {
  const syms = [...new Set([...d.watch, ...d.up, ...d.down, ...d.gainers, ...d.losers].map(m => m.sym))];
  for (let i = 0; i < syms.length; i += 20) {
    let res = {};
    try { res = await api(`/api/moves?days=${d.days}&symbols=${syms.slice(i, i + 20).join(',')}`); } catch (e) {}
    if (seq !== loadSeq) return;
    Object.assign(S.moves, res);
    for (const s of syms.slice(i, i + 20)) {
      const m = res[s];
      document.querySelectorAll(`[data-em="${CSS.escape(s)}"]`).forEach(td => { td.innerHTML = emCell(m); td.dataset.v = m ? m.em : ''; });
      document.querySelectorAll(`[data-lean="${CSS.escape(s)}"]`).forEach(el => {
        el.innerHTML = m ? `expected ±${(m.em * 100).toFixed(1)}% · ${el.dataset.dir > 0 ? 'top of range ' + money(m.hi) : 'bottom of range ' + money(m.lo)}` : 'no options data';
      });
    }
  }
}

async function fillEarnings(d, seq) {
  const syms = d.earnings.map(r => r.sym);
  for (let i = 0; i < syms.length; i += 15) {
    let res = {};
    try { res = await api(`/api/earnings_moves?symbols=${syms.slice(i, i + 15).join(',')}`); } catch (e) {}
    if (seq !== loadSeq) return;
    for (const s of syms.slice(i, i + 15)) {
      const m = res[s];
      document.querySelectorAll(`[data-earn="${CSS.escape(s)}"]`).forEach(td => {
        td.innerHTML = m ? `${emCell(m)}<div class="rng">by ${dayLabel(m.expiry)}</div>` : '<span class="faint">—</span>';
        td.dataset.v = m ? m.em : '';
      });
    }
  }
}

load();

// ---------------------------------------------------------------- insider buying
// Every insider's buys and sales (widened 2026-12-01): by stock, or filing by filing, newest first.
const INS_F = [['all', 'All', 'Every stock with insider trades in the window.'],
  ['cluster', '3+ insiders', 'Stocks where three or more different insiders traded in the window (a cluster).'],
  ['ceo', 'CEO or CFO', 'Stocks where the chief executive or the chief financial officer traded.'],
  ['off', 'Officers & directors', 'Stocks where an officer or director traded, not only large outside owners.'],
  ['big', '$1M+', 'Stocks where insiders traded $1 million or more in the window.'], ['watch', 'My watchlist', 'Only stocks on your watchlist.']];
const INS_SIDE = [['both', 'Buys & sales', 'Open-market purchases and sales together.'], ['buy', 'Buys', 'Only open-market purchases: insiders spending their own money on the stock.'],
  ['sale', 'Sales', 'Only open-market sales. Sales are common and say little: taxes, planned sales, diversifying.']];
const INS_VIEW = [['stock', 'By stock', "One row per stock, with its insiders' trades added up."], ['each', 'Each filing', 'Every filing one by one, newest first (the latest 500).']];
const tipAttrs = (l, t) => t ? ` data-tip-h="${esc(l)}" data-tip="${esc(t)}"` : '';
S.insF = 'all';
S.insSide = INS_SIDE.some(x => x[0] === localStorageGet('insSide')) ? localStorageGet('insSide') : 'both';
S.insView = INS_VIEW.some(x => x[0] === localStorageGet('insView')) ? localStorageGet('insView') : 'stock';
function insButtons() {
  $('insF').innerHTML = INS_F.map(([k, l, t]) => `<button class="fchip ${k === S.insF ? 'on' : ''}" data-k="${k}"${tipAttrs(l, t)}>${l}</button>`).join('');
  $('insSide').innerHTML = INS_SIDE.map(([k, l, t]) => `<button data-k="${k}" class="${k === S.insSide ? 'on' : ''}"${tipAttrs(l, t)}>${l}</button>`).join('');
  $('insView').innerHTML = INS_VIEW.map(([k, l, t]) => `<button data-k="${k}" class="${k === S.insView ? 'on' : ''}"${tipAttrs(l, t)}>${l}</button>`).join('');
}
insButtons();
$('insF').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.insF = b.dataset.k; insButtons(); drawInsiders(); };
$('insSide').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.insSide = b.dataset.k; localStorageSet('insSide', S.insSide); insButtons(); drawInsiders(); };
$('insView').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.insView = b.dataset.k; localStorageSet('insView', S.insView); insButtons(); drawInsiders(); };

async function loadInsiders(days, seq) {
  $('insB').innerHTML = '<tr><td colspan="9"><div class="skel"></div><div class="skel"></div></td></tr>';
  try {
    const d = await api('/api/insiders?days=' + days);
    if (seq !== loadSeq) return;
    S.ins = d; drawInsiders();
  } catch (e) {
    if (seq === loadSeq) $('insB').innerHTML = `<tr><td colspan="9" class="empty err">Couldn't load insider filings: ${esc(e.message)}</td></tr>`;
  }
}

function drawInsiders() {
  const d = S.ins; if (!d || !d.list) return;
  const side = S.insSide, f = S.insF, each = S.insView === 'each';
  $('insSub').textContent = `${d.filings.toLocaleString()} filings over ${TF_WORDS[d.days]}: ${d.buys.toLocaleString()} buys, `
    + `${d.sales.toLocaleString()} sales in ${d.stocks.toLocaleString()} stocks · every insider · stocks over $1`
    + (d.size ? ` · ${d.size}` : '');
  $('insNote').textContent = d.note + ' Sales are common and say little (taxes, planned sales, diversifying); open-market buys are the rarer event.';
  $('insStock').hidden = each; $('insEach').hidden = !each;
  const val = r => side === 'buy' ? r.bought || 0 : side === 'sale' ? r.sold || 0 : (r.bought || 0) + (r.sold || 0);
  const people = r => side === 'buy' ? r.buyers : side === 'sale' ? r.sellers : r.insiders;
  const ceo = r => side === 'buy' ? r.ceo_buy : side === 'sale' ? r.ceo_sell : r.ceo_buy || r.ceo_sell;
  const off = r => side === 'buy' ? r.off_buy : side === 'sale' ? r.off_sell : r.off_buy || r.off_sell;
  const keepStock = r => (side === 'both' || val(r) > 0) && (f === 'all' || (f === 'cluster' && people(r) >= 3) || (f === 'ceo' && ceo(r))
    || (f === 'off' && off(r)) || (f === 'big' && val(r) >= 1e6) || (f === 'watch' && r.watched));
  if (!each) {
    const rows = d.rows.filter(keepStock).sort((a, b) => (a.suspect - b.suspect) || val(b) - val(a)).slice(0, 200);   // ⚠ rows last
    $('insB').innerHTML = rows.map(r => `<tr>
      <td data-about="${esc(r.sym)}"><div class="sym">${symLink(r.sym)}${r.watched ? ' <span class="faint" title="On your watchlist">★</span>' : ''}</div><div class="nm">${esc(r.name)}</div></td>
      <td><div class="who">${r.who.map(w => `${esc(w.name)} <span class="faint">${esc(w.title)}</span>${w.b ? ` <span class="up">+${kmb(w.b)}</span>` : ''}${w.s ? ` <span class="down">−${kmb(w.s)}</span>` : ''}`).join('<br>')}</div></td>
      <td class="r num" data-v="${r.bought || 0}">${r.bought ? `<span class="up">${kmb(r.bought)}</span>` : '<span class="faint">—</span>'}${r.suspect ? ' <span class="warn-x" title="Bigger than 30 days of all trading in this stock: probably a reporting error or a private deal, not an open-market trade">⚠</span>' : ''}</td>
      <td class="r num" data-v="${r.sold || 0}">${r.sold ? `<span class="down">${kmb(r.sold)}</span>` : '<span class="faint">—</span>'}</td>
      <td class="r num" data-v="${people(r)}">${people(r) >= 3 ? `<b class="${side === 'sale' ? 'down' : side === 'buy' ? 'up' : ''}">${people(r)}</b>` : people(r)}</td>
      <td class="r num" data-v="${r.avg_buy ?? ''}">${money(r.avg_buy)}</td>
      <td class="r num" data-v="${Date.parse(r.last)}">${dayLabel(r.last.slice(0, 10))}</td>
      <td class="r" data-v="${r.since ?? ''}">${chg(r.since)}</td>
      <td class="r num" data-v="${r.dv20 ?? ''}">${compact(r.dv20)}</td></tr>`).join('')
      || '<tr><td colspan="9" class="empty">No insider trades match this filter.</td></tr>';
  } else {
    const cluster = new Set(d.rows.filter(r => people(r) >= 3).map(r => r.sym));
    const L = d.list.filter(x => (side === 'both' || x.side === side) && (f === 'all' || (f === 'cluster' && cluster.has(x.sym))
      || (f === 'ceo' && x.ceo) || (f === 'off' && x.off) || (f === 'big' && x.value >= 1e6) || (f === 'watch' && x.watched)));
    $('insLB').innerHTML = L.map(x => `<tr><td class="num" data-v="${Date.parse(x.filed)}">${when(x.filed)}</td>
      <td data-about="${esc(x.sym)}"><span class="sym">${symLink(x.sym)}</span></td><td>${esc(x.insider)}</td><td class="faint">${esc(x.title)}</td>
      <td><span class="chg ${x.side === 'buy' ? 'up' : 'down'}">${x.side === 'buy' ? 'Buy' : 'Sale'}</span></td>
      <td class="r num" data-v="${x.price ?? ''}">${money(x.price)}</td>
      <td class="r num" data-v="${x.qty ?? ''}">${x.qty == null ? '—' : Math.round(x.qty).toLocaleString()}</td>
      <td class="r num" data-v="${x.value ?? ''}">${kmb(x.value)}${x.suspect ? ' <span class="warn-x" title="Bigger than 30 days of all trading in this stock: probably a reporting error or a private deal, not an open-market trade">⚠</span>' : ''}</td>
      <td class="r num ${/^-/.test(x.dOwn) ? 'down' : /^\+|New/.test(x.dOwn) ? 'up' : 'faint'}">${esc(x.dOwn || '—')}</td></tr>`).join('')
      || `<tr><td colspan="9" class="empty">No filings match this filter (this list has the latest ${d.list.length}).</td></tr>`;
  }
  ['insT', 'insL'].forEach(id => { const t = $(id); if (!t._s) { sortable(t); t._s = 1; } });
}

// ---------------------------------------------------------------- ticker tape and index sparklines
function drawTape(d) {
  const seen = new Set(), items = [];
  for (const m of [...d.indexes, ...d.watch, ...d.gainers.slice(0, 6), ...d.losers.slice(0, 6)]) {
    if (!m || !m.sym || seen.has(m.sym) || m.price == null) continue;
    seen.add(m.sym); items.push(m);
  }
  const html = items.map(m => `<a href="${stockHref(m.sym)}"><b>${esc(m.sym)}</b><span class="num" data-lp="${esc(m.sym)}">${money(m.price)}</span><span data-lc="${esc(m.sym)}" data-nd="2">${chg(m.chg1d ?? m.chg, 2)}</span></a>`).join('');
  $('tape').innerHTML = html + html;                        // twice, so the scroll loops without a gap
}

const SPARK_RANGE = {1: '1D', 7: '5D', 30: '1M', 90: '6M', 365: '1Y'};
const SPARK_KEEP = {30: 22, 90: 64, 365: 253};             // the daily series is long; keep the window's sessions
S.spark = {};
async function drawSparks(days, seq) {
  for (const el of document.querySelectorAll('#idx [data-spark]')) {
    const sym = el.dataset.spark, key = sym + ':' + days;
    try {
      if (!S.spark[key]) {
        const rows = await api(`/api/bars/${encodeURIComponent(sym)}?range=${SPARK_RANGE[days] || '1M'}`);
        S.spark[key] = (SPARK_KEEP[days] ? rows.slice(-SPARK_KEEP[days]) : rows).map(r => r.close);
      }
      if (seq !== loadSeq) return;
      spark(el, S.spark[key]);
    } catch (e) { /* a tile without its sparkline is fine */ }
  }
}

function spark(svg, v) {
  if (!v || v.length < 2) return;
  const W = 300, H = 42, lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = v.map((y, i) => `${(i / (v.length - 1) * W).toFixed(1)},${(H - 3 - (y - lo) / span * (H - 6)).toFixed(1)}`).join(' ');
  const c = v[v.length - 1] >= v[0] ? 'var(--up)' : 'var(--down)', id = 'sg' + svg.dataset.spark;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.innerHTML = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${c};stop-opacity:.18"/>`
    + `<stop offset="1" style="stop-color:${c};stop-opacity:0"/></linearGradient></defs>`
    + `<polygon points="0,${H} ${pts} ${W},${H}" style="fill:url(#${id})"/>`
    + `<polyline points="${pts}" fill="none" style="stroke:${c}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
}

// ---------------------------------------------------------------- live news (2026-11-27)
// US: Benzinga headlines pushed by Alpaca's news stream; Canada: Cision's newswire. The server keeps them; this asks
// every 3 seconds for anything new in the chosen filter (every 30 s in a background tab, and not at all after a
// background tab has been hidden for 2 hours, so a forgotten tab doesn't keep the server running).
const LIVE_F = [['top', 'Top stocks'], ['us', 'US'], ['ca', 'Canada'], ['watch', 'Watchlist'], ['all', 'All news']];
const LIVE_EMPTY = {top: 'No headlines for the top stocks yet.', us: 'No US headlines for the top stocks yet.',
  ca: 'No Canadian headlines yet.', watch: 'No headlines for your watchlist yet.', all: 'No headlines yet.'};
S.live = {scope: LIVE_F.some(f => f[0] === localStorageGet('liveScope')) ? localStorageGet('liveScope') : 'top',
  items: [], last: 0, cv: -1, chg: {}, busy: false, hiddenAt: null, tick: 0};
$('liveF').innerHTML = LIVE_F.map(([k, l]) => `<button class="fchip ${k === S.live.scope ? 'on' : ''}" data-k="${k}">${l}</button>`).join('');
$('liveF').onclick = e => {
  const b = e.target.closest('button'); if (!b || b.dataset.k === S.live.scope) return;
  S.live.scope = b.dataset.k; localStorageSet('liveScope', S.live.scope);
  $('liveF').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  Object.assign(S.live, {items: [], last: 0, cv: -1});
  $('live').innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  livePoll();
};

const etClock = new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', second: '2-digit'});
const etShort = new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit'});
const etMonthDay = new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', month: 'short', day: 'numeric'});
const etYmd = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York'});
function liveWhen(iso) {
  const d = new Date(iso);
  return etYmd.format(d) === etYmd.format(new Date()) ? etClock.format(d) : `${etMonthDay.format(d)}<br>${etShort.format(d)}`;
}

function liveChip(c) {
  const v = c.q ? S.live.chg[c.q] : null, cls = v > 0 ? 'up' : v < 0 ? 'down' : '';
  const inner = `${esc(symLabel(c.s))}${c.lab ? `<span class="ex">${esc(c.lab)}</span>` : ''}<span class="lc ${cls}" data-q="${esc(c.q || '')}">${v == null ? '' : pctTxt(v)}</span>`;
  const attrs = `class="schip${c.w ? ' w' : ''}" data-about="${esc(c.q || '')}" data-label="${esc(c.s)}"`;
  const ix = INDEX_INFO[c.s], href = c.href || (ix && ix[1] ? stockHref(c.s) : null);   // an index opens its fund (2026-12-01)
  if (!href) return `<span ${attrs}>${inner}</span>`;
  const ext = href.startsWith('http');
  return `<a ${attrs} href="${ext ? esc(href) : stockHref(c.s)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${inner}</a>`;
}

function liveRow(it, fresh) {
  return `<div class="lv${it.watch ? ' watch' : ''}${fresh ? ' new' : ''}">
    <div class="lt">${liveWhen(it.t)}<div class="src" title="${esc(it.src)}">${esc(it.src)}</div></div>
    <div class="lh"><a href="${esc(it.u)}" target="_blank" rel="noopener" title="${esc(it.sum || '')}">${esc(it.h)}</a>
      ${it.chips.length ? `<div class="meta">${it.chips.map(liveChip).join('')}</div>` : ''}</div></div>`;
}

function drawLive(fresh) {
  const box = $('live'), fromBottom = box.scrollTop > 8 ? box.scrollHeight - box.scrollTop : null;
  box.innerHTML = S.live.items.length ? S.live.items.map(it => liveRow(it, fresh.has(it.id))).join('')
    : `<div class="empty">${LIVE_EMPTY[S.live.scope]} New ones show up here within seconds.</div>`;
  if (fromBottom != null) box.scrollTop = box.scrollHeight - fromBottom;   // reading older items: don't jump
}

function liveChips() {
  document.querySelectorAll('#live [data-q]').forEach(el => {
    const v = S.live.chg[el.dataset.q];
    el.textContent = v == null ? '' : pctTxt(v);
    el.className = 'lc ' + (v > 0 ? 'up' : v < 0 ? 'down' : '');
  });
}

function liveStatus(st) {
  const us = st.us || {}, ca = st.ca || {}, ok = us.state === 'live';
  $('liveH').className = 'live-h ' + (ok ? 'on' : 'warn');
  $('liveSub').textContent = (ok ? 'Live' : ['starting', 'connecting'].includes(us.state) ? 'Connecting…' : 'Reconnecting…')
    + ` · ${(st.today || 0).toLocaleString()} headlines today`;
  const age = ca.checked ? Math.max(0, Math.round((Date.now() - Date.parse(ca.checked)) / 1000)) : null;
  const u = st.universe || {};
  $('liveFoot').innerHTML = `<b>US</b> Benzinga, pushed by Alpaca's stream (${ok ? 'connected' : esc(us.state || '…')})
    · <b>Canada</b> Cision newswire, ${age == null ? 'checking…' : 'checked ' + (age < 90 ? age + ' s' : Math.round(age / 60) + ' min') + ' ago'}${ca.state === 'error' ? ' <span class="err">(not reachable)</span>' : ''}
    · <b>Top stocks</b> S&amp;P 100 + Nasdaq-100 (${u.us || '—'}), TSX 60 (${u.tsx || '—'}), your watchlist and today's biggest movers.
    Ticker change: US real-time (IEX), Canada from Yahoo.`;
}

async function livePoll() {
  if (S.live.busy) return;
  S.live.busy = true;
  const scope = S.live.scope;
  try {
    const r = await api(`/api/live?scope=${scope}&after=${S.live.last}&cv=${S.live.cv}`);
    if (scope !== S.live.scope) return;                     // the filter changed while this was loading
    if (r.chg) { Object.assign(S.live.chg, r.chg); S.live.cv = r.cv; }
    Object.assign(ABOUT, r.about || {});
    const first = S.live.last === 0;
    if (r.items.length || first) {
      const fresh = first ? new Set() : new Set(r.items.map(x => x.id));
      const seen = new Set(S.live.items.map(x => x.id));
      S.live.items = [...r.items.filter(x => !seen.has(x.id)), ...S.live.items]
        .sort((a, b) => b.t.localeCompare(a.t) || b.id - a.id).slice(0, 250);
      drawLive(fresh);
    } else if (r.chg) liveChips();
    S.live.last = Math.max(S.live.last, r.last);
    liveStatus(r.status);
  } catch (e) {
    $('liveH').className = 'live-h warn';
    $('liveSub').innerHTML = `<span class="err">Live feed unavailable: ${esc(e.message)}</span>`;
  } finally { S.live.busy = false; }
}

document.addEventListener('visibilitychange', () => {
  S.live.hiddenAt = document.hidden ? Date.now() : null;
  if (!document.hidden) livePoll();
});
setInterval(() => {
  if (document.hidden) {
    if (Date.now() - (S.live.hiddenAt || Date.now()) > 2 * 3600e3) return;
    if (++S.live.tick % 10) return;
  }
  livePoll();
}, 3000);
livePoll();

// ---------------------------------------------------------------- unusual options activity (2026-12-01)
// Contracts trading at least twice their open interest with real money behind them, from a background scan of the
// watchlist, the index funds, the popular names and the day's movers (every ~20 minutes while the market is open).
const UOA_F = [['all', 'All', 'Every unusual contract from the latest scan.'], ['C', 'Calls', 'Only calls: the right to buy, usually a bet or hedge on the price rising.'],
  ['P', 'Puts', 'Only puts: the right to sell, usually a bet or hedge on the price falling.'], ['watch', 'My watchlist', 'Only stocks on your watchlist.'],
  ['big', '$5M+', 'Only contracts with $5 million or more of premium today.']];
S.uoaF = 'all';
$('uoaF').innerHTML = UOA_F.map(([k, l, t]) => `<button class="fchip ${k === 'all' ? 'on' : ''}" data-k="${k}" data-tip-h="${l}" data-tip="${esc(t)}">${l}</button>`).join('');
$('uoaT').tHead.innerHTML = '<tr>' + [['Stock'], ['Contract'], ['Days left', 'r'], ['Volume today', 'r'], ['Open interest', 'r'], ['× open int.', 'r'],
  ['Premium', 'r'], ['Strike vs price', 'r'], ['IV', 'r'], ['Last trade', 'r']].map(([l, c]) => tipTh(l, c)).join('') + '</tr>';
$('uoaT').closest('.card').querySelector('h2').innerHTML = tipSpan('Unusual options activity', TIPS['Unusual options activity']);
$('uoaF').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.uoaF = b.dataset.k;
  $('uoaF').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); drawUnusual(); };
async function loadUnusual() {
  try {
    S.uoa = await api('/api/unusual'); drawUnusual();
    if (S.uoa.scanning && !S.uoa.rows.length) setTimeout(loadUnusual, 20000);
  } catch (e) { $('uoaB').innerHTML = `<tr><td colspan="10" class="empty err">Couldn't load: ${esc(e.message)}</td></tr>`; }
}
function drawUnusual() {
  const d = S.uoa; if (!d) return;
  const watch = new Set(((S.d && S.d.watch) || []).map(m => m.sym));
  const at = d.asof ? new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}).format(new Date(d.asof)) : '';
  $('uoaSub').textContent = d.scanning && !d.rows.length ? 'Scanning the options market (about 2 minutes)…'
    : `${d.rows.length} contracts trading 2×+ their open interest, $500K+ premium ($2M+ for index funds), 7+ days to expiry · ${d.names} stocks scanned ${at} ET${d.scanning ? ' · updating…' : ''}`;
  const f = S.uoaF;
  const rows = d.rows.filter(r => f === 'all' || r.cp === f || (f === 'watch' && watch.has(r.sym)) || (f === 'big' && r.premium >= 5e6));
  $('uoaB').innerHTML = rows.map(r => `<tr>
    <td data-about="${esc(r.sym)}"><span class="sym">${symLink(r.sym)}</span>${watch.has(r.sym) ? ' <span class="faint" title="On your watchlist">★</span>' : ''}</td>
    <td><span class="chg ${r.cp === 'C' ? 'up' : 'down'}">${esc(expLabel(r.exp, r.k, r.cp))}</span></td>
    <td class="r num" data-v="${r.dte}">${r.dte}</td>
    <td class="r num" data-v="${r.vol}">${r.vol.toLocaleString()}</td>
    <td class="r num" data-v="${r.oi}">${r.oi.toLocaleString()}</td>
    <td class="r num" data-v="${r.ratio}">${r.ratio >= 10 ? r.ratio.toFixed(0) : r.ratio.toFixed(1)}×</td>
    <td class="r num" data-v="${r.premium}">${kmb(r.premium)}</td>
    <td class="r" data-v="${r.otm}">${moneyness(r)}</td>
    <td class="r num" data-v="${r.iv ?? ''}">${r.iv == null ? '—' : (r.iv * 100).toFixed(0) + '%'}</td>
    <td class="r num">${r.last_trade ? when(r.last_trade + 'Z') : '—'}</td></tr>`).join('')
    || `<tr><td colspan="10" class="empty">${d.scanning ? 'Scanning…' : 'No unusual contracts match this filter.'}</td></tr>`;
  $('uoaNote').textContent = "Shown as information, not a tested signal: volume can't tell a buy from a sell, and much of it is hedging, "
    + 'spreads and market makers. Premium = contracts × average price × 100. Source: Alpaca\'s free options feed (volume, prices) and its '
    + 'contract list (open interest as of the last report).';
  const tb = $('uoaT'); if (!tb._s) { sortable(tb); tb._s = 1; }
}
loadUnusual();
setInterval(() => { if (!document.hidden) loadUnusual(); }, 5 * 60e3);
