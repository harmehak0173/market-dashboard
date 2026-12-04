// Stock page: price history chart, key numbers, lean, expected moves and headlines.
const $ = id => document.getElementById(id);
const SYM = decodeURIComponent(location.pathname.split('/').filter(Boolean).pop() || '').toUpperCase();
const RANGES = [['1D', 'Today'], ['5D', '5 days'], ['1M', '1 month'], ['6M', '6 months'], ['1Y', '1 year'], ['5Y', '5 years']];
const TAGS = ['All', 'Deal', 'Probe / legal', 'Leadership', 'Analyst', 'Results / guidance', 'Rules / approvals', 'Other'];
const S = {info: null, tag: 'All', range: localStorageGet('range') || '1Y', daily: null};
document.title = SYM + ' · Stock Analysis Dashboard';
$('home').href = '/?mode=stocks&days=' + getDays();

timeframe($('tf'), () => { $('home').href = '/?mode=stocks&days=' + getDays(); loadInfo().then(() => drawInsider()); loadNews(); });
$('theme').onclick = toggleTheme;
searchBox($('q'), $('qs'), sym => location.href = stockHref(sym));
$('rng').innerHTML = RANGES.map(([r, t]) => `<button data-r="${r}" title="${t}" class="${r === S.range ? 'on' : ''}">${r}</button>`).join('');
$('rng').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.range = b.dataset.r; localStorageSet('range', S.range);
  $('rng').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); loadChart(); };
$('tagF').innerHTML = TAGS.map(t => `<button class="fchip ${t === 'All' ? 'on' : ''}" data-t="${esc(t)}">${esc(t)}</button>`).join('');
$('tagF').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.tag = b.dataset.t;
  $('tagF').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); drawNews(); };
// tone of each headline (from its wording), like the main page's filter (2026-12-01)
S.tone = 'all';
function toneButtons() {
  const it = (S.news && S.news.items) || [], np = it.filter(n => n.tone > 0).length, nn = it.filter(n => n.tone < 0).length;
  $('toneF').innerHTML = [['all', 'Any tone', ''], ['p', '● Positive', np], ['n', '● Negative', nn]].map(([k, l, c]) =>
    `<button class="fchip ${k === S.tone ? 'on' : ''}" data-k="${k}"><span class="${k === 'p' ? 'up' : k === 'n' ? 'down' : ''}">${l}</span>${c !== '' ? ` <span class="faint">${c}</span>` : ''}</button>`).join('');
}
toneButtons();
$('toneF').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.tone = b.dataset.k; toneButtons(); drawNews(); };

// ---------------------------------------------------------------- chart
// Chart tools (2026-12-01): bar length on the 1D and 5D charts, pre-market and after-hours bars, an
// indicator menu (averages, volume, the current-price line) and lines you draw yourself (kept for each stock in this
// browser). EMA 9/21, RSI 14, MACD and VWAP came off the chart on 2026-12-02: they failed as buy/sell rules (1 Dec 2026).
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
let chart, candles, volume, ma1, ma2;
const TF_OPTS = {'1D': [['1Min', '1 min'], ['5Min', '5 min'], ['15Min', '15 min']], '5D': [['15Min', '15 min'], ['30Min', '30 min'], ['1Hour', '1 hour']]};
const TF_DEF = {'1D': '5Min', '5D': '30Min'};
const TF_SEC = {'1Min': 60, '5Min': 300, '15Min': 900, '30Min': 1800, '1Hour': 3600};
const RANGE_WORD = Object.fromEntries(RANGES);
S.tf = lsJSON('tf') || {};
S.ext = localStorageGet('ext') === '1';
const isIntra = () => S.range === '1D' || S.range === '5D';
const tfOf = r => (TF_OPTS[r] || []).some(x => x[0] === S.tf[r]) ? S.tf[r] : TF_DEF[r];
function barWords() {
  if (!isIntra()) return S.range === '5Y' ? 'weekly bars' : 'daily bars';
  return TF_OPTS[S.range].find(x => x[0] === tfOf(S.range))[1].replace(' ', '-') + ' bars' + (S.ext ? ', with overnight, pre-market and after-hours trading' : '');
}
function drawTfButtons() {
  const r = S.range, intra = isIntra();
  $('tfSel').innerHTML = intra
    ? TF_OPTS[r].map(([k, l]) => `<button data-tf="${k}" class="${k === tfOf(r) ? 'on' : ''}" title="${l} bars">${l}</button>`).join('')
    : `<button class="on" disabled title="${r === '5Y' ? 'The 5-year chart uses weekly bars' : 'Daily bars: choose 1D or 5D for shorter ones'}">${r === '5Y' ? '1 week' : '1 day'}</button>`;
  $('extBtn').disabled = !intra;
  $('extBtn').classList.toggle('on', S.ext && intra);
  $('extBtn').title = intra ? 'Show trading outside 9:30 am - 4 pm ET, drawn lighter: overnight (8 pm - 4 am), pre-market (4-9:30 am) and after hours (4-8 pm)'
    : 'Overnight, pre-market and after-hours trading: on the 1D and 5D charts';
}
$('tfSel').onclick = e => { const b = e.target.closest('button[data-tf]'); if (!b) return; S.tf[S.range] = b.dataset.tf; lsSaveJSON('tf', S.tf); loadChart(); };
$('extBtn').onclick = () => { S.ext = !S.ext; localStorageSet('ext', S.ext ? '1' : '0'); loadChart(); };

// indicator menu
const IND = [
  ['ma', '50- and 200-day averages', 'var(--ind-ma50)', 'Simple averages of the last 50 and 200 daily closes (10 and 40 weeks on the 5Y chart). Trend rules on them did not predict returns (lean score test 2017-2026; 200-day trend-following across funds, 27 Nov 2026)'],
  ['vol', 'Volume', 'var(--line2)', 'Shares traded in each bar'],
  ['last', 'Current price line', 'var(--muted)', 'A dotted line across the chart at the latest price'],
];
S.ind = Object.assign({ma: 1, vol: 1, last: 1}, lsJSON('ind') || {});
const indOff = k => k === 'ma' && isIntra();
function drawIndMenu() {
  const n = IND.filter(([k]) => S.ind[k] && !indOff(k)).length;
  $('indN').textContent = n || '';
  $('ind').innerHTML = IND.map(([k, l, c, t]) => `<label class="dd-i${indOff(k) ? ' off' : ''}" title="${esc(t)}">
      <input type="checkbox" data-k="${k}" ${S.ind[k] ? 'checked' : ''} ${indOff(k) ? 'disabled' : ''}><i style="background:${c}"></i>
      <span>${l}${indOff(k) ? '<em>On the daily and weekly charts</em>' : ''}</span></label>`).join('')
    + '<div class="dd-n">For reading a chart, not signals: trend rules on the averages did not predict returns, and EMA, RSI, MACD and VWAP '
    + 'were taken off the chart after failing as buy/sell rules (tests of 1 Dec 2026). Hover an item for its numbers.</div>';
}
$('ind').onchange = e => {
  const k = e.target.dataset.k; if (!k) return;
  S.ind[k] = e.target.checked ? 1 : 0; lsSaveJSON('ind', S.ind);
  drawIndMenu(); drawIndicators();
};
$('indBtn').onclick = e => { e.stopPropagation(); $('ind').hidden = !$('ind').hidden; };
document.addEventListener('click', e => { if (!e.target.closest('#indDD')) $('ind').hidden = true; });

const fade = (c, a) => {                                    // a theme colour, see-through
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) { const n = parseInt(m[1], 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }
  const r = /rgba?\(([^)]+)\)/.exec(c);
  if (r) { const p = r[1].split(','); return `rgba(${p[0]},${p[1]},${p[2]},${a})`; }
  return c;
};
const chartOpts = () => ({
  autoSize: true,
  layout: {background: {type: 'solid', color: css('--panel')}, textColor: css('--faint'), fontFamily: css('--mono'), fontSize: 11},
  grid: {vertLines: {visible: false}, horzLines: {color: css('--rule')}},          // horizontal grid only
  rightPriceScale: {borderColor: css('--line'), minimumWidth: 78},          // the same width in every pane, so they line up
  timeScale: {borderColor: css('--line'), timeVisible: isIntra(), secondsVisible: false},
  crosshair: {mode: LightweightCharts.CrosshairMode.Normal,
    vertLine: {color: css('--line2'), labelBackgroundColor: css('--line2')}, horzLine: {color: css('--line2'), labelBackgroundColor: css('--line2')}},
});
function makeChart() {
  const el = $('chart'); el.innerHTML = '';
  chart = LightweightCharts.createChart(el, chartOpts());
  candles = chart.addCandlestickSeries({upColor: css('--up-c'), downColor: css('--down-c'), borderVisible: false, wickUpColor: css('--up-c'), wickDownColor: css('--down-c'),
    priceLineStyle: LightweightCharts.LineStyle.Dotted});
  volume = chart.addHistogramSeries({priceFormat: {type: 'volume'}, priceScaleId: '', color: css('--line2'), lastValueVisible: false, priceLineVisible: false});
  volume.priceScale().applyOptions({scaleMargins: {top: 0.82, bottom: 0}});
  const line = c => ({color: c, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false});
  ma1 = chart.addLineSeries(line(css('--ind-ma50')));
  ma2 = chart.addLineSeries(Object.assign(line(css('--ind-ma200')), {lineStyle: LightweightCharts.LineStyle.Dashed}));
  chart.subscribeClick(onChartClick);
  DRAW.objs = null;
}
function dropCharts() {
  if (chart) { try { chart.remove(); } catch (e) {} }
  chart = null; DRAW.objs = null;
}

function drawIndicators() {
  if (!chart || !S.rows) return;
  const rows = S.rows, vis = rows.filter(r => !r.w);
  const intraday = isIntra(), weekly = S.range === '5Y';
  ma1.setData(S.ind.ma && !intraday ? sma(rows, weekly ? 10 : 50) : []);
  ma2.setData(S.ind.ma && !intraday ? sma(rows, weekly ? 40 : 200) : []);
  volume.applyOptions({visible: !!S.ind.vol});
  candles.applyOptions({priceLineVisible: !!S.ind.last});
  const seg = [];
  if (S.ind.ma && !intraday) seg.push(`<span style="color:var(--ind-ma50)">━</span> ${weekly ? '10-week' : '50-day'} average <span style="color:var(--ind-ma200)">┅</span> ${weekly ? '40-week' : '200-day'} average`);
  if (vis.some(r => r.x)) seg.push('lighter bars: outside 9:30 am – 4 pm' + (vis.some(r => r.o) ? ' (overnight bars from Blue Ocean, one of the overnight venues)' : ''));
  const iex = rows.some(r => r.iex);
  seg.push('prices adjusted for splits and dividends' + (iex ? ' · the latest ~15 minutes are real-time IEX bars (lighter volume: IEX trades only)' : '')
    + (lqLive() ? ' · last price live' : ''));
  $('legend').innerHTML = seg.join(' &nbsp;·&nbsp; ');
}
const sma = (rows, n) => rows.map((r, i) => i + 1 < n ? null : {time: r.time, value: rows.slice(i + 1 - n, i + 1).reduce((a, b) => a + b.close, 0) / n}).filter(Boolean);
function candleOf(r) {                                     // pre-market and after-hours bars are drawn lighter
  const o = {time: r.time, open: r.open, high: r.high, low: r.low, close: r.close};
  if (r.x) { const c = fade(r.close >= r.open ? css('--up-c') : css('--down-c'), 0.38); Object.assign(o, {color: c, wickColor: c, borderColor: c}); }
  return o;
}

let chartSeq = 0;
async function loadChart() {
  const seq = ++chartSeq, r = S.range, daily = ['1M', '6M', '1Y'].includes(r), intraday = isIntra();
  drawTfButtons(); drawIndMenu();
  $('chartSub').textContent = RANGE_WORD[r] + ' · ' + barWords();
  let rows;
  try {
    if (daily) { S.daily = S.daily || await api(`/api/bars/${encodeURIComponent(SYM)}?range=1Y`); rows = S.daily; }
    else rows = await api(`/api/bars/${encodeURIComponent(SYM)}?range=${r}` + (intraday ? `&tf=${tfOf(r)}&ext=${S.ext ? 1 : 0}` : ''));
  } catch (e) {
    if (seq !== chartSeq) return;
    dropCharts(); $('chart').innerHTML = `<div class="empty err">Couldn't load prices: ${esc(e.message)}</div>`; return;
  }
  if (seq !== chartSeq) return;                            // a newer choice is already loading
  if (!chart) makeChart();
  S.rows = rows.map(x => Object.assign({}, x));            // copies: the live price updates the last one
  const vis = S.rows.filter(x => !x.w);                    // "w": the session before (sent for settling indicators; not drawn)
  candles.setData(vis.map(candleOf));
  const up = fade(css('--up-c'), 0.4), dn = fade(css('--down-c'), 0.4), grey = fade(css('--faint'), 0.3);     // volume at 40%
  volume.setData(vis.map(x => ({time: x.time, value: x.volume, color: x.iex || x.x ? grey : x.close >= x.open ? up : dn})));
  chart.applyOptions({timeScale: {timeVisible: intraday}});
  drawIndicators();
  if (daily) { const n = {'1M': 21, '6M': 126, '1Y': 252}[r]; chart.timeScale().setVisibleLogicalRange({from: Math.max(0, vis.length - n), to: vis.length + 1}); }
  else chart.timeScale().fitContent();
  paintDrawings(); drawTools();
}
window.addEventListener('themechange', () => { dropCharts(); loadChart(); });

// ---------------------------------------------------------------- lines you draw (kept for each stock in this browser)
const DRAW = {mode: null, first: null, objs: null};
S.draw = Object.assign({h: [], t: []}, lsJSON('draw:' + SYM) || {});
const saveDraw = () => lsSaveJSON('draw:' + SYM, S.draw);
const p2s = n => String(n).padStart(2, '0');
const tKey = t => t && typeof t === 'object' ? `${t.year}-${p2s(t.month)}-${p2s(t.day)}` : t;
const tWord = t => typeof t === 'string' ? new Date(t + 'T12:00:00Z').toLocaleDateString('en-US', {timeZone: 'UTC', month: 'short', day: 'numeric'})
  : new Date(t * 1000).toLocaleString('en-US', {timeZone: 'UTC', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
function drawTools() {
  const n = S.draw.h.length + S.draw.t.length;
  $('draw').innerHTML = `<button class="tbtn ${DRAW.mode === 'h' ? 'on' : ''}" data-m="h" title="A line across the chart at one price: click this, then the chart">─ Price line</button>
    <button class="tbtn ${DRAW.mode === 't' ? 'on' : ''}" data-m="t" title="A line between two points: click this, then two places on the chart">╱ Trend line</button>
    ${n ? `<button class="tbtn" data-m="clear" title="Remove all your lines on ${esc(SYM)}">Clear</button>` : ''}
    ${DRAW.mode ? `<span class="hint">${DRAW.mode === 'h' ? 'Click the chart at the price you want' : DRAW.first ? 'Now click the second point' : 'Click the first point on the chart'} · Esc cancels</span>` : ''}`;
  $('chart').classList.toggle('drawing', !!DRAW.mode);
}
$('draw').onclick = e => {
  const b = e.target.closest('button[data-m]'); if (!b) return;
  if (b.dataset.m === 'clear') { S.draw = {h: [], t: []}; saveDraw(); DRAW.mode = null; }
  else DRAW.mode = DRAW.mode === b.dataset.m ? null : b.dataset.m;
  DRAW.first = null; drawTools(); paintDrawings();
};
document.addEventListener('keydown', e => { if (e.key === 'Escape' && DRAW.mode) { DRAW.mode = DRAW.first = null; drawTools(); } });
function onChartClick(p) {
  if (!DRAW.mode || !p || !p.point || !candles) return;
  const v = candles.coordinateToPrice(p.point.y);
  if (v == null || !isFinite(v)) return;
  const px = +v.toFixed(v < 10 ? 4 : 2);
  if (DRAW.mode === 'h') { S.draw.h.push(px); DRAW.mode = null; }
  else {
    if (p.time === undefined) return;                       // past the last bar
    const pt = {t: tKey(p.time), p: px};
    if (!DRAW.first) { DRAW.first = pt; drawTools(); return; }
    if (pt.t === DRAW.first.t) return;
    S.draw.t.push(DRAW.first.t < pt.t ? {a: DRAW.first, b: pt} : {a: pt, b: DRAW.first});
    DRAW.mode = DRAW.first = null;
  }
  saveDraw(); drawTools(); paintDrawings();
}
function paintDrawings() {
  if (!chart || !candles) return;
  const o = DRAW.objs || {pl: [], ts: []};
  o.pl.forEach(l => { try { candles.removePriceLine(l); } catch (e) {} });
  o.ts.forEach(s => { try { chart.removeSeries(s); } catch (e) {} });
  o.pl = S.draw.h.map(p => candles.createPriceLine({price: p, color: css('--draw'), lineWidth: 1, lineStyle: LightweightCharts.LineStyle.Dashed, axisLabelVisible: true, title: ''}));
  const have = new Set((S.rows || []).filter(r => !r.w).map(r => r.time));
  const on = S.draw.t.filter(l => have.has(l.a.t) && have.has(l.b.t));      // a trend line shows on the bars it was drawn on
  o.ts = on.map(l => {
    const s = chart.addLineSeries({color: css('--draw'), lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
      autoscaleInfoProvider: () => null});
    s.setData([{time: l.a.t, value: l.a.p}, {time: l.b.t, value: l.b.p}]);
    return s;
  });
  DRAW.objs = o;
  const off = S.draw.t.length - on.length;
  $('drawList').innerHTML = !(S.draw.h.length || S.draw.t.length) ? '' : '<span>Your lines:</span>'
    + S.draw.h.map((p, i) => `<span class="dchip">─ ${money(p)}<button data-dh="${i}" title="Remove">×</button></span>`).join('')
    + S.draw.t.map((l, i) => `<span class="dchip${on.includes(l) ? '' : ' off'}">╱ ${esc(tWord(l.a.t))} ${money(l.a.p)} → ${esc(tWord(l.b.t))} ${money(l.b.p)}<button data-dt="${i}" title="Remove">×</button></span>`).join('')
    + (off ? `<span class="faint">(${off === 1 ? 'one trend line was' : off + ' trend lines were'} drawn on another chart range: switch back to see ${off === 1 ? 'it' : 'them'})</span>` : '');
}
$('drawList').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.dh !== undefined) S.draw.h.splice(+b.dataset.dh, 1);
  if (b.dataset.dt !== undefined) S.draw.t.splice(+b.dataset.dt, 1);
  saveDraw(); drawTools(); paintDrawings();
};

// ---------------------------------------------------------------- info
// Opened from an index (^GSPC opens SPY, 2026-12-01): say so at the top of the fund's page.
const FROM_INDEX = new URLSearchParams(location.search).get('from');
if (FROM_INDEX && INDEX_INFO[FROM_INDEX] && INDEX_INFO[FROM_INDEX][1] === SYM) {
  const ix = INDEX_INFO[FROM_INDEX];
  $('idxNote').innerHTML = `You opened <b>${esc(FROM_INDEX)}</b>, the ${esc(ix[0])} index. An index can't be bought, so this page
    shows <b>${esc(SYM)}</b>, ${esc(ix[2] || 'the fund that tracks it')}.`;
  $('idxNote').hidden = false;
}
// A symbol no US exchange lists (2026-12-01): one plain message instead of a page of failed cards.
function notListed() {
  document.body.classList.add('unlisted');
  $('sym').textContent = SYM;
  $('status').textContent = 'Not a US-listed stock or fund';
  const ix = INDEX_INFO[SYM];
  $('idxNote').innerHTML = (ix ? `<b>${esc(SYM)}</b> is the ${esc(ix[0])}. It isn't a stock or fund, so there's no page for it here.`
    : /\.PVT$/.test(SYM) ? `<b>${esc(SYM)}</b> is how Yahoo Finance tags a private company: it has no shares on a stock exchange, so there are no prices to show.`
    : `No US exchange lists <b>${esc(SYM)}</b>. It may be a private company, a foreign or delisted stock, or a typo.`)
    + ' Search for a company above, or go back to the <a href="/">main page</a>.';
  $('idxNote').hidden = false;
}
async function loadInfo() {
  $('status').textContent = S.info ? `Updating to ${TF_WORDS[getDays()]}…` : 'Loading…';
  document.body.classList.add('busy');
  $('busy').textContent = `Loading ${TF_WORDS[getDays()]}…`;
  let d;
  try { d = await api(`/api/stock/${encodeURIComponent(SYM)}?days=${getDays()}`); }
  catch (e) {
    if (/^Unknown symbol/.test(e.message)) return notListed();
    $('status').innerHTML = `<span class="err">${esc(e.message)}</span>`; $('sym').textContent = SYM; return;
  }
  finally { document.body.classList.remove('busy'); }
  S.info = d;
  drawInsider();                                           // the insider list follows the window (needs S.info)
  const w = TF_WORDS[d.days];
  $('status').textContent = 'Prices as of ' + dayLabel(d.last) + ' · delayed ~15 min';
  $('sym').textContent = d.sym; $('name').textContent = d.name;
  $('px').textContent = money(d.price); $('px').dataset.lp = d.sym; delete $('px').dataset.px;
  const ref = d.chg != null ? d.price / (1 + d.chg) : '';
  $('pxchg').innerHTML = `<span data-l24="${esc(d.sym)}" data-nd="2"><span class="faint">—</span></span> <span class="muted">24 hours</span>`
    + ` &nbsp;<span data-lw="${esc(d.sym)}" data-ref="${ref}" data-nd="2">${chg(d.chg, 2)}</span> <span class="muted">over ${w}</span><span class="livebadge off" id="pxlive"></span>`;
  topQuote(d.sym, d.price, `<span data-lw="${esc(d.sym)}" data-ref="${ref}" data-nd="2">${chg(d.chg, 2)}</span><span class="tq-w">${Object.fromEntries(TFS)[d.days]}</span>`);
  setWatch(d.watched);
  const pos = d.hi52 > d.lo52 ? (d.price - d.lo52) / (d.hi52 - d.lo52) * 100 : 50;
  const k = (l, v, t) => `<div class="kpi"><div class="l">${t ? tipSpan(l, t) : esc(l)}</div><div class="v">${v}</div></div>`;
  const PERF_TIP = {'1D': 'since the previous close', '1W': 'over the last week', '1M': 'over the last month', '3M': 'over the last 3 months',
    'YTD': 'since the last close of last year', '1Y': 'over the last year'};
  $('kpis').innerHTML = [
    k('Change · ' + w, `<span data-lw="${esc(d.sym)}" data-ref="${ref}">${chg(d.chg)}</span>`, 'The price change over the window chosen at the top.'),
    ...['1D', '1W', '1M', '3M', 'YTD', '1Y'].filter(x => d.perf[x] != null && x !== {1: '1D', 7: '1W', 30: '1M', 90: '3M', 365: '1Y'}[d.days])
      .map(x => k(x, x === '1D' ? `<span data-lc="${esc(d.sym)}" data-nd="1">${chg(d.perf[x])}</span>` : chg(d.perf[x]), 'The price change ' + PERF_TIP[x] + '.')),
    `<div class="kpi"><div class="l">${tipSpan('52-week range', "The lowest and highest prices of the last 52 weeks; the dot shows where today's price sits.")}</div><div class="v num" style="font-size:13px">${money(d.lo52)} – ${money(d.hi52)}</div><div class="rangebar"><i style="left:${pos.toFixed(1)}%"></i></div></div>`,
    k('50-day average', money(d.sma50), 'The average closing price of the last 50 trading days.'),
    k('200-day average', money(d.sma200), 'The average closing price of the last 200 trading days.'),
    k('Avg daily $ traded', compact(d.dv20), TIPS['Avg daily $ traded']),
    k('Expected move · ' + w, d.em ? `±${(d.em * 100).toFixed(1)}%` : '—', 'The move option prices imply over the window chosen at the top, up or down.'),
    k('Implied volatility', d.iv ? (d.iv * 100).toFixed(0) + '%' : '—', 'The yearly swing that at-the-money options about a month out assume. Higher means the market expects bigger moves.'),
    k('Next earnings', `<span id="kEarn">${d.earnings ? dayLabel(d.earnings) : d.fund ? '—' : d.earnings_pending ? '<span class="faint">checking…</span>' : '<span class="faint" title="Yahoo has no date yet">Not set yet</span>'}</span>`, 'The date of the next quarterly report (Yahoo Finance\'s calendar).'),
  ].join('');
  $('leanSub').textContent = 'Headlines and analyst calls over ' + w;
  $('lean').innerHTML = d.fund ? '<div class="note">Funds are not scored: the lean is meant for single companies.</div>'
    : `<div style="display:flex;gap:12px;align-items:center">${scoreBadge(d.lean.score, d.lean.why)}<div class="note">on a scale from −4 (all negative) to +4 (all positive)</div></div>
       ${leanParts(d.lean, w)}
       <div class="note" style="margin-top:10px">Headline tone (up to ±2) plus analyst upgrades, downgrades and price-target changes (up to ±2). It describes the news, not the future: tested May–Nov 2026, it did not predict moves. The trend signals (50-day and 200-day averages, 3-month return) were taken out on 24 Nov 2026 because they did not predict anything over 2017–2026.</div>`;
  lqSet(S.wl || [], [], d.sym); lqApply(); lqPoll();
  if (d.earnings_pending && !S.earnRetry) { S.earnRetry = 1; setTimeout(() => loadInfo(), 8000); }   // Yahoo was slow: ask again
}

// What makes up the lean (2026-12-02): the two halves of the score, then every headline that counted, newest first.
function leanParts(L, w) {
  if (!L || L.items === undefined) return `<div style="margin-top:10px">${((L && L.why) || []).map(x => `<span class="chip">${esc(x)}</span>`).join('') || '<span class="muted">No signals.</span>'}</div>`;
  const pts = v => `<b class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}</b>`;
  const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const parts = `<div class="lean-parts">
      <div>${tipSpan('Headline tone', "Each headline whose wording reads positive counts +1 and negative −1; the total counts up to ±2. Headlines count when they name this stock and at most two others.")}
        ${pts(L.tone_pts)} <span class="faint">from ${pl(L.news_pos, 'positive headline', 'positive headlines')} and ${pl(L.news_neg, 'negative', 'negative')}${Math.abs(L.news_pos - L.news_neg) > 2 ? ', capped at ±2' : ''}</span></div>
      <div>${tipSpan('Analyst calls', 'Upgrades and price-target raises count +1, downgrades and cuts −1; the total counts up to ±2.')}
        ${pts(L.analyst_pts)} <span class="faint">from ${pl(L.raises, 'raise or upgrade', 'raises or upgrades')} and ${pl(L.cuts, 'cut or downgrade', 'cuts or downgrades')}${Math.abs(L.raises - L.cuts) > 2 ? ', capped at ±2' : ''}</span></div></div>`;
  if (!L.items.length) return parts + `<div class="note" style="margin-top:8px">No headline over ${esc(w)} had a clear tone${L.n ? ` (${pl(L.n, 'headline', 'headlines')} read, none positive or negative)` : ''}.</div>`;
  const rows = L.items.map(n => `<div class="lean-i"><span class="lean-s ${n.tone > 0 ? 'up' : 'down'}">${n.tone > 0 ? '+1' : '−1'}</span>
      <div><a href="${esc(n.u || '#')}" target="_blank" rel="noopener">${esc(n.h)}</a>
        <div class="faint">${when(n.t)} · ${esc(n.src || 'Benzinga')}${n.analyst ? ' · analyst call' : ''}</div></div></div>`).join('');
  return parts + `<div class="lean-list">${rows}</div>`
    + (L.neutral ? `<div class="note" style="margin-top:6px">${pl(L.neutral, 'other headline', 'other headlines')} over ${esc(w)} had no clear tone and did not count.</div>` : '');
}

// The option card and the headlines load on their own, so the page's main numbers show first (2026-12-01).
document.querySelectorAll('#term')[0].closest('table').querySelectorAll('th .tip').forEach(s => { s.dataset.tip = TIPS[s.dataset.tipH] || ''; });
async function loadTerm() {
  try {
    const rows = await api('/api/term/' + encodeURIComponent(SYM));
    $('term').innerHTML = rows.map(t => `<tr><td>${esc(t.label)}</td><td class="num">${dayLabel(t.expiry)}</td><td class="r num">${(t.iv * 100).toFixed(0)}%</td><td class="r">${emCell(t)}</td></tr>`).join('')
      || '<tr><td colspan="4" class="empty">No option quotes for this symbol.</td></tr>';
  } catch (e) { $('term').innerHTML = `<tr><td colspan="4" class="empty">${esc(e.message)}</td></tr>`; }
}
let newsSeq = 0;
async function loadNews() {
  const seq = ++newsSeq;
  try {
    const d = await api(`/api/news/${encodeURIComponent(SYM)}?days=${getDays()}`);
    if (seq === newsSeq) { S.news = d; drawNews(); }
  } catch (e) { $('news').innerHTML = `<div class="empty err">Couldn't load headlines: ${esc(e.message)}</div>`; }
}

// Live price on the stock page: the header, the 1D tile and the chart's last candle (2026-12-01).
const nyParts = new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'});
function nyWall(dt) {
  const p = Object.fromEntries(nyParts.formatToParts(dt).map(x => [x.type, x.value]));
  return {sec: Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) / 1000, day: `${p.year}-${p.month}-${p.day}`};
}
function liveCandle(q) {
  if (!q || !chart || !S.rows || !S.rows.length || S.range === '5Y') return;
  const intraday = isIntra();
  if (q.ext && !(intraday && S.ext)) return;               // pre-market and after-hours trades only on the charts that show them
  const at = nyWall(new Date(q.t));
  let last = S.rows[S.rows.length - 1];
  const t = intraday ? at.sec - at.sec % (TF_SEC[tfOf(S.range)] || 300) : at.day;
  if (t < last.time) return;
  if (t === last.time) Object.assign(last, {high: Math.max(last.high, q.p), low: Math.min(last.low, q.p), close: q.p});
  else {
    if (intraday && Math.floor((t + 14400) / 86400) !== Math.floor((last.time + 14400) / 86400)) return;   // a new trading day (from 8 pm) starts with the next load
    last = {time: t, open: last.close, high: Math.max(last.close, q.p), low: Math.min(last.close, q.p), close: q.p, volume: 0, iex: 1};
    const m = Math.floor(t % 86400 / 60);
    if (intraday && !(m >= 570 && m < 960)) last.x = 1;
    S.rows.push(last);
  }
  candles.update(candleOf(last));
  drawIndicators();
}
LQ.listeners.push(r => {
  const q = r.q[SYM]; if (!q) return;
  liveCandle(q);
  const b = $('pxlive');
  if (b) {
    const s = r.session, fresh = q.t && Date.now() - Date.parse(q.t) < 15 * 60e3, night = q.src === 'overnight' || s === 'overnight';
    b.textContent = s === 'pause' ? 'Evening pause' : night ? 'Overnight · ' + hmNY(q.t)
      : s === 'open' ? (fresh ? 'Live' : 'Last trade ' + hmNY(q.t))
      : s === 'pre' ? 'Pre-market' : s === 'post' ? 'After hours' : 'Closed';
    b.className = 'livebadge ' + (night || s === 'pause' ? 'ext' : s === 'open' ? '' : s === 'closed' ? 'off' : 'ext');
    topBadge(b);
  }
  if (!document.body.classList.contains('busy'))            // "Updating to 30 days…" stays until the new window is in
    $('status').textContent = `${SESSION_WORD[r.session] || ''} · ${SRC_WORD[q.src] || SRC_WORD.stream}`   // the badge shows the trade time
      + (S.info ? ' · other numbers as of ' + dayLabel(S.info.last) + (r.session === 'open' ? ', ~15 min delayed' : '') : '');
  drawQuote();                                             // market cap and P/E follow the live price
});

function drawNews() {
  const d = S.news; if (!d) return;
  const by = d.by_source || {};
  $('newsSub').textContent = `${d.total} headlines over ${TF_WORDS[d.days]} · Benzinga ${by.Alpaca || 0}, Yahoo ${by.Yahoo || 0}, Nasdaq ${by.Nasdaq || 0}`
    + (Date.parse(d.news_from) > Date.parse(d.since) + 864e5 ? ` · Benzinga's archive starts ${when(d.news_from)}` : '')
    + (d.days > 1 ? ' · Yahoo and Nasdaq give their latest stories only' : '');
  toneButtons();
  const items = d.items.filter(n => (S.tag === 'All' || n.tag === S.tag) && (S.tone === 'all' || (S.tone === 'p' ? n.tone > 0 : n.tone < 0)));
  $('news').innerHTML = items.map(n => `<div class="feed-item"><div class="time">${n.approx ? '~' : ''}${when(n.time)}<div class="src">${esc(n.source || n.via)}</div></div>
    <div><div class="h"><a href="${esc(n.url)}" target="_blank" rel="noopener">${n.video ? '▶ ' : ''}${esc(n.headline)}</a></div>
    <div class="meta"><span class="tag">${esc(n.tag)}</span>${(n.symbols || []).filter(s => s !== d.sym).slice(0, 5).map(symChip).join('')}</div></div></div>`).join('')
    || '<div class="empty">No headlines in this window.</div>';
}

function setWatch(on) {
  const b = $('watch'); b.dataset.on = on ? '1' : '';
  b.textContent = on ? '★ On your watchlist' : '☆ Add to watchlist';
  b.classList.toggle('primary', !on);
}
$('watch').onclick = async () => {
  const on = $('watch').dataset.on === '1';
  try { await api('/api/watchlist/' + encodeURIComponent(SYM), {method: on ? 'DELETE' : 'POST'}); setWatch(!on); loadWl(); toast(on ? SYM + ' removed from your watchlist' : SYM + ' added to your watchlist'); }
  catch (e) { toast(e.message, 4000); }
};

// Every Form 4 transaction for this stock over 2 years (widened 2026-12-01 from open-market buys/sales over 12 months).
const INS_KIND = [['all', 'All', 'Every Form 4 transaction.'], ['buy', 'Buys', 'Open-market purchases: insiders spending their own money on the stock.'],
  ['sale', 'Sales', 'Open-market sales. Sales are common and say little: taxes, planned sales, diversifying.'],
  ['other', 'Options, grants, gifts', 'Option exercises, stock grants and awards, gifts, tax withholding and other transactions that are not market trades.']];
S.insKind = 'all';
$('insKind').innerHTML = INS_KIND.map(([k, l, t]) => `<button data-k="${k}" class="${k === 'all' ? 'on' : ''}" data-tip-h="${l}" data-tip="${esc(t)}">${l}</button>`).join('');
$('insKind').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.insKind = b.dataset.k;
  $('insKind').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); drawInsider(); };
async function loadInsider() {
  try { S.insd = await api('/api/insiders/' + encodeURIComponent(SYM)); drawInsider(); if (S.hold) drawHolders(); }
  catch (e) { $('insSum').innerHTML = `<span class="err">Couldn't load insider filings: ${esc(e.message)}</span>`; }
}
function drawInsider() {
  const d = S.insd; if (!d) return;
  const y = d.year, t = d.two_years, ppl = n => `${n} ${n === 1 ? 'person' : 'people'}`;
  // the top bar's window (1D ... 1Y) filters the list, unless "all 2 years" is chosen (2026-12-01)
  const since = S.info && S.info.since ? S.info.since.slice(0, 10) : null, days = getDays();
  const inWin = r => S.insAll || !since || r.filed.slice(0, 10) > since;
  const kindOk = r => S.insKind === 'all' || r.side === S.insKind;
  let rows = d.rows.filter(r => kindOk(r) && inWin(r));
  const nWin = d.rows.filter(inWin).length;
  // nothing filed in the window: show the latest filings instead of an empty table (2026-12-02); newest first
  const latest = !S.insAll && !rows.length ? d.rows.filter(kindOk).slice(0, 25) : null;
  if (latest) rows = latest;
  $('insSum').innerHTML = (t.n
    ? `Last 12 months: insiders <b class="up">bought ${kmb(y.bought)}</b> (${ppl(y.buyers)}) and <b class="down">sold ${kmb(y.sold)}</b>
       (${ppl(y.sellers)}), plus ${y.other} option exercises, grants, gifts and tax withholdings. Over 2 years: ${t.n} filings,
       bought ${kmb(t.bought)}, sold ${kmb(t.sold)}.
       <span class="faint">Sales are common and say little (taxes, planned sales, diversifying); open-market buys are the rarer event.</span>`
    : 'No insider transactions filed in the last 2 years.')
    + `<div class="ins-win">${S.insAll ? `Showing all ${d.rows.length} filings from the last 2 years.`
        : latest && latest.length ? `No ${S.insKind === 'all' ? '' : INS_KIND.find(k => k[0] === S.insKind)[1].toLowerCase() + ' '}filings in the last ${TF_WORDS[days]} (the top bar), so these are the latest ${latest.length}, back to ${dayLabel(latest[latest.length - 1].filed.slice(0, 10))}.`
        : `Showing filings from the last ${TF_WORDS[days]} (the top bar): ${nWin} of ${d.rows.length} in 2 years.`}
       <button class="linkbtn" id="insAllBtn">${S.insAll ? `Follow the top bar (${TF_WORDS[days]})` : 'Show all 2 years'}</button></div>`
    + `<div class="note" style="margin-top:6px">Source: ${esc(d.source)}. ${esc(d.note)}</div>`;
  $('insAllBtn').onclick = () => { S.insAll = !S.insAll; drawInsider(); };
  $('insB').innerHTML = rows.map(r => `<tr><td class="num" data-v="${Date.parse(r.filed)}">${dayLabel(r.filed.slice(0, 10))}</td><td>${esc(r.insider)}</td>
    <td class="faint">${esc(r.title)}</td>
    <td>${r.side === 'other' ? `<span class="tag">${esc(r.type)}</span>` : `<span class="chg ${r.side === 'buy' ? 'up' : 'down'}">${esc(r.type)}</span>`}</td>
    <td class="r num" data-v="${r.price ?? ''}">${r.price ? money(r.price) : '—'}</td>
    <td class="r num" data-v="${r.qty ?? ''}">${r.qty == null ? '—' : Math.round(r.qty).toLocaleString()}</td>
    <td class="r num" data-v="${r.value ?? ''}">${r.value ? kmb(r.value) : '—'}</td>
    <td class="r num" data-v="${r.owned ?? ''}">${r.owned == null ? '—' : Math.round(r.owned).toLocaleString()}${r.dOwn ? ` <span class="${/^-/.test(r.dOwn) ? 'down' : 'up'}">${esc(r.dOwn)}</span>` : ''}</td></tr>`).join('')
    || `<tr><td colspan="8" class="empty">No ${S.insKind === 'all' ? '' : INS_KIND.find(k => k[0] === S.insKind)[1].toLowerCase() + ' '}filings
        in the last 2 years.</td></tr>`;
  const tb = $('insTS'); if (!tb._s) { sortable(tb); tb._s = 1; }       // click a column title to sort
}

async function loadReact() {
  try { S.react = await api('/api/earnreact/' + encodeURIComponent(SYM)); }
  catch (e) { S.react = {error: e.message}; }
  drawReact();
}

// ---------------------------------------------------------------- before and after earnings, day by day
const DAYS = ['start', '−7', '−6', '−5', '−4', '−3', '−2', '−1', 'News', '+1', '+2', '+3', '+4', '+5', '+6', '+7'];
const dayWords = i => i === 0 ? 'Start: the close 8 trading days before the news'
  : i < 8 ? `${8 - i} trading day${i === 7 ? '' : 's'} before the news${i === 7 ? ' (last close before it)' : ''}`
  : i === 8 ? 'First close after the news' : `${i - 8} trading day${i === 9 ? '' : 's'} after the reaction`;
const sp = v => v == null ? '—' : (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(1) + '%';
S.pathMode = localStorageGet('pathMode') || 'raw';

function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(x))); const f = x / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; }

// One line per series over the 16 points (start, 7 days before, news, 7 days after); hover shows every series' value.
function pathChart(box, series) {
  const el = box.querySelector('.plot'), tip = box.querySelector('.tip');
  const W = Math.max(260, el.clientWidth), H = 220, M = {l: 48, r: 96, t: 16, b: 26}, N = DAYS.length;
  const vals = series.flatMap(x => x.values).filter(v => v != null);
  if (!vals.length) { el.innerHTML = '<div class="empty">Not enough reports.</div>'; return; }
  let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const pad = (hi - lo || 0.01) * 0.1; lo -= pad; hi += pad;
  const step = niceStep((hi - lo) / 4);
  const X = i => M.l + i * (W - M.l - M.r) / (N - 1), Y = v => M.t + (hi - v) / (hi - lo) * (H - M.t - M.b);
  let g = '';
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-12; t += step) {
    const z = Math.abs(t) < step / 1000;
    g += `<line x1="${M.l}" x2="${W - M.r}" y1="${Y(t)}" y2="${Y(t)}" style="stroke:var(${z ? '--line2' : '--line'})" stroke-width="1"/>`
      + `<text x="${M.l - 6}" y="${Y(t) + 4}" text-anchor="end" font-size="11" style="fill:var(--muted)">${z ? '0%' : sp(t)}</text>`;
  }
  const nx = (X(7) + X(8)) / 2;
  g += `<line x1="${nx}" x2="${nx}" y1="${M.t - 6}" y2="${H - M.b}" style="stroke:var(--faint)" stroke-dasharray="3 3"/>`
    + `<text x="${nx}" y="${M.t - 8}" text-anchor="middle" font-size="10.5" style="fill:var(--muted)">earnings news</text>`;
  const every = W < 520 ? 2 : 1;
  DAYS.forEach((d, i) => {
    if (i % every === 0 || i === 8) g += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle" font-size="10.5" style="fill:var(--muted)">${d}</text>`;
  });
  const ends = [];
  series.forEach(x => {
    let dpath = '', pen = false;
    x.values.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      dpath += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`; pen = true;
    });
    g += `<path d="${dpath}" fill="none" style="stroke:${x.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    const li = x.values.map((v, i) => v == null ? -1 : i).filter(i => i >= 0).pop();
    if (li != null) ends.push({x, i: li, y: Y(x.values[li])});
  });
  ends.sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 14) ends[k].y = ends[k - 1].y + 14;   // keep end labels apart
  ends.forEach(e => {
    g += `<circle cx="${X(e.i)}" cy="${Y(e.x.values[e.i])}" r="3" style="fill:${e.x.color}"/>`
      + `<text x="${X(e.i) + 7}" y="${e.y + 4}" font-size="11.5" style="fill:var(--ink)">${esc(e.x.name.replace(/ \(.*/, ''))} ${sp(e.x.values[e.i])}</text>`;
  });
  g += `<line class="xh" x1="0" x2="0" y1="${M.t}" y2="${H - M.b}" style="stroke:var(--muted);display:none" stroke-width="1"/>`
    + series.map((x, k) => `<circle class="hd" data-k="${k}" r="4.5" style="fill:${x.color};stroke:var(--panel2);display:none" stroke-width="2"/>`).join('')
    + `<rect x="${M.l - 10}" y="0" width="${W - M.l - M.r + 20}" height="${H}" fill="transparent"/>`;
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${esc(series.map(x => x.name).join(' vs '))}, day by day around earnings">${g}</svg>`;
  const svg = el.querySelector('svg'), xh = svg.querySelector('.xh');
  const move = ev => {
    const r = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(N - 1, Math.round((ev.clientX - r.left - M.l) / ((W - M.l - M.r) / (N - 1)))));
    xh.setAttribute('x1', X(i)); xh.setAttribute('x2', X(i)); xh.style.display = '';
    svg.querySelectorAll('.hd').forEach(c => {
      const v = series[+c.dataset.k].values[i];
      if (v == null) { c.style.display = 'none'; return; }
      c.setAttribute('cx', X(i)); c.setAttribute('cy', Y(v)); c.style.display = '';
    });
    tip.innerHTML = `<b>${dayWords(i)}</b>` + series.map(x => `<div><i style="display:inline-block;width:10px;height:2px;background:${x.color};`
      + `vertical-align:middle;margin-right:6px"></i>${esc(x.name)}: <b style="display:inline">${sp(x.values[i])}</b></div>`).join('');
    tip.style.display = 'block';
    const bx = box.getBoundingClientRect(), tw = tip.offsetWidth;
    let left = ev.clientX - bx.left + 14;
    if (left + tw > bx.width - 4) left = ev.clientX - bx.left - tw - 14;
    tip.style.left = left + 'px'; tip.style.top = (ev.clientY - bx.top - 10) + 'px';
  };
  const leave = () => { xh.style.display = 'none'; svg.querySelectorAll('.hd').forEach(c => c.style.display = 'none'); tip.style.display = 'none'; };
  svg.addEventListener('mousemove', move);
  svg.addEventListener('mouseleave', leave);
  svg.addEventListener('touchstart', ev => move(ev.touches[0]), {passive: true});
}

function drawReact() {
  const r = S.react; if (!r) return;
  const clear = () => { $('reactT').innerHTML = ''; $('reactNote').innerHTML = ''; };
  if (r.error) { clear(); $('react').innerHTML = `<span class="err">Couldn't load past earnings reports: ${esc(r.error)}</span>`; return; }
  if (r.fund) { clear(); $('react').innerHTML = '<span class="muted">Funds have no earnings reports.</span>'; return; }
  const s = r.summary, n = r.next, P = r.pooled, by = r.by_result || [], X = S.pathMode === 'x';
  const cell = (a, x) => !a ? '<span class="faint">—</span>'
    : `${chg(a.avg)}<div class="why">${x ? `vs S&amp;P 500 ${pctTxt(x.avg)} · ` : ''}rose ${a.up} of ${a.n}</div>`;
  const head = (n ? `<b>Next report ${dayLabel(n.time.slice(0, 10))}</b> (${pd(n.time)}).` : '<b>No upcoming report date yet.</b>')
    + (r.next_em ? ` Options price <b>±${(r.next_em.em * 100).toFixed(1)}%</b> through ${dayLabel(r.next_em.expiry)}, report included.` : '')
    + (s ? ` On its last ${s.n} reports ${esc(r.sym)} rose ${s.up} times and fell ${s.down} on the news; the average reaction was`
      + ` <b>±${(s.avg_abs * 100).toFixed(1)}%</b> (largest ${pctTxt(s.max)} and ${pctTxt(s.min)}).` : '');
  const groups = by.length ? `<div style="overflow-x:auto;margin-top:10px"><table class="t"><thead><tr><th>${esc(r.sym)} when it…</th><th class="r">Reports</th>
      <th class="r">7 days before</th><th class="r">Reaction</th><th class="r">7 days after</th></tr></thead><tbody>
      ${by.map(g => `<tr><td><span class="chg ${g.result === 'beat' ? 'up' : g.result === 'missed' ? 'down' : ''}">${g.result === 'beat' ? 'Beat' : g.result === 'missed' ? 'Missed' : 'In line'}</span>
        <div class="why">the analysts' estimate</div></td><td class="r num">${g.n}<div class="why">since ${g.first.slice(0, 4)}</div></td>
        <td class="r">${cell(g.pre, g.pre_x)}</td><td class="r">${cell(g.move, g.move_x)}</td><td class="r">${cell(g.post, g.post_x)}</td></tr>`).join('')}
      </tbody></table></div>` : '';
  const T = r.tell;
  const tell = T ? `<div class="note" style="margin-top:8px"><b>Is ${esc(r.sym)}'s run-up a tell?</b> Against the S&amp;P 500 it averaged
      ${pctTxt(T.gap, 1)} ${T.gap >= 0 ? 'more' : 'less'} in the 7 days before its ${T.nb} beats than before its ${T.nm} misses.
      ${T.t != null && Math.abs(T.t) >= 2.5 ? `That gap is large for this many reports (t = ${T.t.toFixed(1)}), but one stock's past can still mislead; check the all-company chart.`
        : `With this few reports and moves this big, a gap like that turns up by chance (t = ${T.t == null ? '—' : T.t.toFixed(1)}; 2.5+ would be needed).`}</div>` : '';
  const RU = r.runup || [], ru = k => RU.find(g => g.group === k);
  const usable = ru('rose') && ru('fell') ? `<div class="note" style="margin-top:6px"><b>What you'd have known beforehand.</b>
      You see the run-up before the report, not the result. When ${esc(r.sym)} beat the S&amp;P 500 in the 7 days before (${ru('rose').n} times),
      it went on to beat the estimate ${ru('rose').beats} times and the news moved it ${pctTxt(ru('rose').move)} on average (up ${ru('rose').up} of ${ru('rose').n}).
      When it lagged (${ru('fell').n} times): ${ru('fell').beats} beats, ${pctTxt(ru('fell').move)} on the news (up ${ru('fell').up} of ${ru('fell').n}).</div>` : '';
  const pick = res => by.find(g => g.result === res);
  const mine = [['beat', 'Beat', 'var(--s1)'], ['missed', 'Missed', 'var(--s2)']].filter(([k]) => pick(k))
    .map(([k, name, color]) => ({name: `${name} (${pick(k).n})`, color, values: pick(k)[X ? 'path_x' : 'path']}));
  const pp = P && P.path;
  const theirs = pp ? [['beat', 'Beat', 'var(--s1)'], ['miss', 'Missed', 'var(--s2)']].filter(([k]) => pp[k])
    .map(([k, name, color]) => ({name: `${name} (${pp[k].n.toLocaleString()})`, color, values: pp[k][X ? 'ex' : 'raw']})) : [];
  const chartBox = (id, title, sub, list) => `<div class="pchart" id="${id}"><h3>${title}</h3><div class="sub">${sub}</div>
      <div class="legend">${list.map(x => `<span><i style="background:${x.color}"></i>${esc(x.name)}</span>`).join('')}</div>
      <div class="plot"></div><div class="tip"></div></div>`;
  let pooled = '';
  if (P && P.leak && P.beat && P.miss) {
    const L = P.leak, fails = (P.rules || []).filter(x => !x.pass).length, all = (P.rules || []).length;
    pooled = `<div class="verdict" style="margin-top:12px"><b>Across ${P.companies.toLocaleString()} companies (${P.reports.toLocaleString()} reports, ${P.from.slice(0, 4)}–${P.to.slice(0, 4)}):</b>
      in the 7 days before a beat, stocks were ${pctTxt(P.beat.pre.ex, 2)} vs the average stock; before a miss, ${pctTxt(P.miss.pre.ex, 2)}.
      The gap of ${pctTxt(L.gap, 2)} is ${Math.abs(L.t) >= 2.5 ? 'consistent across months' : 'too small and too uneven to be a tell (t = ' + L.t.toFixed(1) + '; 2.5+ needed)'}.
      Companies beat ${pctTxt(P.shares.beat, 0).replace('+', '')} of the time, so a beat is what the market already expects.
      ${all ? `Trading on it (owning the days before reports, buying after a run-up or a sell-off into the news, or buying after a beat) ${fails === all ? `passed none of ${all} tests` : `passed ${all - fails} of ${all} tests`}.` : ''}</div>`;
  }
  const since = by.length ? by.map(g => g.first).sort()[0].slice(0, 4) : '';
  const charts = mine.length ? `<div style="display:flex;align-items:center;gap:10px;margin-top:14px;flex-wrap:wrap"><b>Day by day, on average</b>
      <span class="muted" style="font-size:12px">move from the close 8 trading days before the news</span><div style="flex:1"></div>
      <div class="seg" id="pathMode"><button data-m="raw" class="${X ? '' : 'on'}">Stock price</button><button data-m="x" class="${X ? 'on' : ''}">vs the market</button></div></div>
      <div class="paths one">${chartBox('pc1', esc(r.sym), `its ${by.reduce((a, g) => a + g.n, 0)} reports since ${since}`, mine)}</div>` : '';
  $('react').innerHTML = `<div>${head}</div>${groups}${tell}${usable}${charts}${pooled}`;
  if (mine.length) pathChart($('pc1'), mine);
  const pm = $('pathMode');
  if (pm) pm.onclick = e => { const b = e.target.closest('button'); if (!b) return; S.pathMode = b.dataset.m; localStorageSet('pathMode', S.pathMode); drawReact(); };

  const dcell = v => `<td class="d ${v == null ? 'faint' : v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v == null ? '·' : sp(v)}</td>`;
  $('reactT').innerHTML = r.rows.length ? `<table class="t days" id="reactRows"><thead>
      <tr><th colspan="2"></th><th class="d" colspan="8" style="text-align:center">7 trading days before the news</th><th class="d news"></th>
        <th class="d" colspan="8" style="text-align:center">7 trading days after</th></tr>
      <tr><th>Report</th><th>Result</th>${DAYS.slice(1, 8).map(d => `<th class="d">${d}</th>`).join('')}<th class="d tot">Total</th>
        <th class="d news">Reaction</th>${DAYS.slice(9).map(d => `<th class="d">${d}</th>`).join('')}<th class="d tot">Total</th></tr></thead><tbody>
      ${r.rows.map(x => `<tr><td class="num" style="white-space:nowrap">${dayYear(x.date)}<div class="why">${esc(x.timing)}</div></td>
        <td>${x.result ? `<span class="chg ${x.result === 'beat' ? 'up' : x.result === 'missed' ? 'down' : ''}">${x.result}</span>` : '<span class="faint">—</span>'}
          ${x.surprise == null ? '' : `<div class="why">${pctTxt(x.surprise / 100)}</div>`}</td>
        ${(x.before || []).map(dcell).join('')}<td class="d tot">${x.pre == null ? '—' : chg(x.pre)}</td>
        <td class="d news">${chg(x.move)}</td>${(x.after || []).map(dcell).join('')}
        <td class="d tot">${x.post == null ? '<span class="faint">—</span>' : chg(x.post)}</td></tr>`).join('')}
      </tbody></table>` : '';
  $('reactNote').innerHTML = `<b>How this is measured.</b> The 7 trading days before = the 7 daily moves up to the last close before the news
    (for a report after the close that includes the report day itself). Reaction = that close to the first close after the news (reports before the open react
    the same day, after the close the next day). The 7 days after start from the reaction close; a dot means that day hasn't happened yet.
    “vs the market” takes off the S&amp;P 500's move (SPY) for this stock and the average liquid stock's move for all companies.
    With ${r.reports || r.rows.length} reports in all (${by.map(g => `${g.n} ${g.result}`).join(', ')}), one stock's averages swing a lot from a few quarters;
    the all-company chart is the reliable one. Report times and estimates from Yahoo; closes adjusted for splits.`;
}
let _rz;
window.addEventListener('resize', () => { clearTimeout(_rz); _rz = setTimeout(() => S.react && drawReact(), 200); });
window.addEventListener('themechange', () => S.react && drawReact());
const dayYear = isoDate => new Date(isoDate + 'T12:00:00-05:00').toLocaleDateString('en-US', {timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric'});
const pd = iso => { const h = +iso.slice(11, 13); return h >= 16 ? 'after the close' : h > 0 && h < 12 ? 'before the open' : 'time not given'; };

// ---------------------------------------------------------------- BlackRock and other big holders (13F)
const shs = x => x == null ? '—' : x >= 1e9 ? (x / 1e9).toFixed(2) + 'B' : x >= 1e6 ? (x / 1e6).toFixed(1) + 'M'
  : x >= 1e3 ? (x / 1e3).toFixed(0) + 'K' : String(Math.round(x));
const pctN = (x, d = 1) => x == null ? '—' : (x * 100).toFixed(d) + '%';

// Big holders (2026-12-01): every institution in the
// latest quarter's 13F filings and every insider with a reported position, in one list, largest first.
S.holdKind = 'all';
async function loadHolders() {
  try { S.hold = await api('/api/holders/' + encodeURIComponent(SYM)); }
  catch (e) { $('holdSum').innerHTML = `<span class="err">Couldn't load holder data: ${esc(e.message)}</span>`; return; }
  drawHolders();
}
// Insiders' Form 4 trades (the Insider trades card's 2 years, S.insd), merged into the holder list on 2026-12-01: each
// insider's latest transaction with its price per share, the average price of their open-market buys, and the insiders
// Yahoo's list leaves out (often the directors who bought).
const insKey = s => String(s || '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
const tDay = t => (/^\d{4}-\d\d-\d\d/.test(t.traded || '') ? t.traded : t.filed).slice(0, 10);
const ROLE_WORD = {Dir: 'Director', '10%': '10% owner', Pres: 'President', COB: 'Chair'};
function holdInsiders(d) {
  const f4 = new Map();
  for (const r of (S.insd && S.insd.rows) || []) {                  // newest filing first
    const k = insKey(r.insider); let p = f4.get(k);
    if (!p) f4.set(k, p = {last: r, buys: []});
    if (r.side === 'buy' && r.price > 0 && r.qty > 0) p.buys.push(r);
  }
  for (const p of f4.values()) {
    const q = p.buys.reduce((s, b) => s + b.qty, 0);
    p.avg = q ? p.buys.reduce((s, b) => s + b.price * b.qty, 0) / q : null;
  }
  const seen = new Set();
  const out = (d.insiders || []).map(r => {
    const k = insKey(r.name), p = f4.get(k); seen.add(k);
    const newer = p && (!r.date || tDay(p.last) >= r.date);         // Yahoo's "latest" skips tax withholding, so Form 4 is often newer
    return Object.assign({kind: 'insider'}, r, {f4: p, trade: newer ? p.last : null, date: newer ? tDay(p.last) : r.date});
  });
  for (const [k, p] of f4) if (!seen.has(k) && p.last.owned > 0)
    out.push({kind: 'insider', name: p.last.insider, role: String(p.last.title || 'Insider').split(/,\s*/).map(w => ROLE_WORD[w] || w).join(', '),
              shares: p.last.owned, pct: d.shares_out ? p.last.owned / d.shares_out : null, f4: p, trade: p.last, date: tDay(p.last)});
  return out;
}
function holdTrade(r) {
  const t = r.trade;
  if (!t) return `<span class="muted">${esc(r.last || '—')}</span>`;
  const cls = t.side === 'buy' ? 'up' : t.side === 'sale' ? 'down' : 'muted', n = Math.round(t.qty || 0).toLocaleString();
  return `<span class="${cls}">${esc(t.type)}</span> <span class="num">${t.price > 0 ? `${n} at ${money(t.price)}` : `${n} shares`}</span>`;
}
function holdBuy(r, px) {
  const p = r.f4;
  if (!p || p.avg == null) return `<td class="r col-buy" data-v="-1" data-tip-h="Bought at" data-tip="${esc(S.insd
    ? 'No open-market purchases in the last 2 years of Form 4 filings. Most insiders get their shares from grants, awards or option exercises.'
    : 'Loading their Form 4 filings…')}"><span class="faint">—</span></td>`;
  const ch = px ? px / p.avg - 1 : null, nb = p.buys.length;
  const list = p.buys.map(b => `${Math.round(b.qty).toLocaleString()} shares at ${money(b.price)} on ${dayYear(tDay(b))}`).join('; ');
  return `<td class="r col-buy num" data-v="${p.avg}" data-tip-h="${nb} open-market ${nb === 1 ? 'buy' : 'buys'}, last 2 years" data-tip="${esc(list)}.">`
    + `${money(p.avg)}${ch == null ? '' : ` <span class="${ch >= 0 ? 'up' : 'down'}">${pctTxt(ch, 1)}</span>`}</td>`;
}
function drawHolders() {
  const d = S.hold; if (!d) return;
  const inst = (d.rows || []).map(r => Object.assign({kind: 'inst'}, r));
  const ins = holdInsiders(d);
  const all = inst.concat(ins).sort((x, y) => (y.shares || 0) - (x.shares || 0));
  const A = d.active || {}, h = k => A[k] && A[k].holders != null ? A[k].holders.toLocaleString() : '—';
  $('holdSub').textContent = (d.as_of ? `Institutions on ${dayYear(d.as_of)} from 13F filings (filed up to 45 days after the quarter ends)` : 'Institutions from 13F filings')
    + ' · insiders from their latest Form 4';
  const own = [];
  if (d.inst_pct) own.push(`institutions own <b>${pctN(d.inst_pct)}</b> of ${esc(d.sym)} (${inst.length.toLocaleString()} holders)`);
  if (d.insiders_pct != null) own.push(`insiders <b>${pctN(d.insiders_pct)}</b>`);
  $('holdSum').innerHTML = !all.length ? '<span class="muted">No holder data for this symbol.</span>'
    : (own.length ? own.join(', ').replace(/^./, ch => ch.toUpperCase()) + '.' : '')
      + (A['Increased Positions'] ? ` Last quarter ${h('Increased Positions')} institutions added shares, ${h('Decreased Positions')} cut,
         ${h('New Positions')} bought for the first time and ${h('Sold Out Positions')} sold out.` : '');
  $('holdKind').innerHTML = [['all', 'All', all.length], ['inst', 'Institutions', inst.length], ['insider', 'Insiders', ins.length]]
    .map(([k, l, n]) => `<button data-k="${k}" class="${k === S.holdKind ? 'on' : ''}">${l} <span class="faint">${n.toLocaleString()}</span></button>`).join('');
  const q = ($('holdQ').value || '').trim().toLowerCase(), px = livePx() || (S.info && S.info.price) || null;
  S.holdPx = px;
  const rows = all.filter(r => (S.holdKind === 'all' || r.kind === S.holdKind) && (!q || r.name.toLowerCase().includes(q)));
  const tb = $('holdT'), insView = S.holdKind === 'insider';
  tb.classList.toggle('ins-view', insView);                         // "Bought at" shows in the Insiders view only
  const chTh = tb.tHead.rows[0].cells[6], chWant = insView ? 'Latest trade' : 'Change';
  if (chTh && chTh.textContent.trim() !== chWant) chTh.innerHTML = tipSpan(chWant, TIPS['holdT:' + chWant]);
  $('holdB').innerHTML = rows.map(r => `<tr><td>${esc(r.name)}</td><td class="muted">${r.kind === 'inst' ? 'Institution' : esc(r.role || 'Insider')}</td>
      <td class="r num" data-v="${r.shares ?? ''}">${shs(r.shares)}</td>
      <td class="r num" data-v="${r.pct ?? ''}">${r.pct == null ? '—' : pctN(r.pct, 2)}</td>
      <td class="r num" data-v="${r.shares && px ? r.shares * px : ''}">${r.shares && px ? kmb(r.shares * px) : '—'}</td>
      ${r.kind === 'inst' ? '<td class="r col-buy" data-v=""></td>' : holdBuy(r, px)}
      <td class="r" data-v="${r.kind === 'inst' ? (r.chg ?? '') : ''}">${r.kind === 'inst'
        ? `<span class="num ${r.chg > 0 ? 'up' : r.chg < 0 ? 'down' : 'muted'}">${r.chg > 0 ? '+' : r.chg < 0 ? '−' : ''}${shs(Math.abs(r.chg || 0))}</span><span class="faint num"> (${pctTxt(r.chg_pct, 1)})</span>`
        : holdTrade(r)}</td>
      <td class="r num" data-v="${r.date ? Date.parse(r.date) : ''}">${r.date ? dayYear(r.date) : '—'}</td></tr>`).join('')
    || `<tr><td colspan="8" class="empty">${all.length ? 'No holder matches.' : 'No holder data.'}</td></tr>`;
  if (!tb._s) { sortable(tb); tb._s = 1; }
  $('holdNote').innerHTML = `Institutions: every fund manager that filed a 13F for the latest quarter, with its position at the quarter's end (Nasdaq).
    Insiders: officers, directors and owners of 10% or more, with the shares they reported holding directly and indirectly (Yahoo Finance),
    plus anyone else with a Form 4 filing in the last 2 years, with the shares they owned after it. Each insider's latest trade with its price,
    and the average price of their open-market buys, come from those Form 4 filings (OpenInsider).
    % of company uses ${shs(d.shares_out)} shares outstanding.${d.stale ? ` ${d.stale.toLocaleString()} managers whose newest filing is from an
    earlier quarter (often renamed or merged firms) are left out.` : ''}`;
}
$('holdKind').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.holdKind = b.dataset.k; drawHolders(); };
$('holdQ').oninput = () => drawHolders();

async function loadSignal() {
  try {
    const d = await api('/api/signal/' + encodeURIComponent(SYM));
    $('sigCard').hidden = d.kind === 'none';              // shown only where a tested rule applies (2026-12-01)
    if (d.kind === 'none') return;
    $('sig').innerHTML = d.kind === 'tested' ? bouncePanel(d) : btcPanel(d, SYM);
    if (d.kind === 'btc') $('sigSub').textContent = `${SYM} holds Bitcoin, so the Bitcoin 50-day rule applies (checked on Bitcoin's own price)`;
    clearTimeout(S.sigT);
    if (d.kind === 'tested' && d.market_open) S.sigT = setTimeout(loadSignal, 60000);
  } catch (e) { $('sig').innerHTML = `<div class="err">Couldn't load a signal: ${esc(e.message)}</div>`; }
}

// ---------------------------------------------------------------- valuation, buybacks and short interest (facts + what the tests found)
const FUND_ROWS = [
  ['ep', 'Price / earnings', v => v > 0 ? (1 / v).toFixed(1) : 'loss-making', '10 = cheapest on earnings',
    'The share price divided by the earnings per share of the last 12 months: how many dollars you pay for each $1 of yearly profit. Lower is cheaper for the profit the company makes; "loss-making" means it lost money over the last 12 months. Uses today\'s price, the way brokers show it.'],
  ['bp', 'Price / book value', v => (1 / v).toFixed(1), '10 = cheapest on book value',
    'The share price divided by book value per share. Book value is what the company owns minus what it owes, from its latest balance sheet. Below 1 means the stock costs less than its net assets on paper. Uses today\'s price.'],
  ['sp', 'Price / sales', v => (1 / v).toFixed(1), '10 = cheapest on sales',
    'The company\'s market value divided by its revenue over the last 12 months: how many dollars you pay for each $1 of yearly sales. Useful for companies with little or no profit. Uses today\'s price.'],
  ['gpa', 'Gross profit / assets', v => (v * 100).toFixed(0) + '%', '10 = most profitable',
    'Revenue minus the direct cost of what was sold, divided by everything the company owns (last fiscal year): how much the business earns for its size.'],
  ['roe', 'Return on equity', v => (v * 100).toFixed(0) + '%', '10 = highest',
    'Net profit divided by shareholders\' equity (last fiscal year): the profit made for each $1 of the owners\' money in the business.'],
  ['byield', 'Buyback yield (last fiscal year)', v => (v * 100).toFixed(1) + '%', '10 = biggest buybacks',
    'Cash spent buying back the company\'s own shares in the last fiscal year, divided by its market value. Buybacks return cash to shareholders by shrinking the share count.'],
  ['npy', 'Net payout yield (dividends + buybacks - new shares)', v => (v * 100).toFixed(1) + '%', '10 = most returned',
    'Dividends plus buybacks, minus money raised by selling new shares, divided by market value (last fiscal year): the cash actually returned to shareholders. Negative means it raised more than it paid out.'],
  ['netiss', 'Share count change over a year', v => pctTxt(v, 1), '1 = shrinking most',
    'How much the number of shares changed over a year. Positive means new shares were issued (stock pay, acquisitions or raising money), so each share owns a smaller slice of the company; negative means buybacks shrank the count.'],
];
const tipLabel = (label, tip) => `<span class="tip" data-tip-h="${esc(label)}" data-tip="${esc(tip)}">${esc(label)}</span>`;
const testWord = t => {
  if (!t) return '';
  const b = t.buy, a = t.avoid;
  if ((b && b.pass) || (a && a.pass)) return `<span class="up"><b>passed</b></span>`;
  const best = b ? `best tenth ${pctTxt(b.excess, 2)}/month vs the average stock, t ${b.t.toFixed(1)}` : '';
  return `<span class="faint">no edge${best ? ' · ' + best : ''}</span>`;
};

async function loadFund() {
  let d;
  try { d = await api('/api/fundamentals/' + encodeURIComponent(SYM)); }
  catch (e) { $('fundB').innerHTML = `<tr><td colspan="3" class="err">Couldn't load fundamentals: ${esc(e.message)}</td></tr>`; return; }
  const F = d.fund, V = (F && F.values) || {}, T = (F && F.tests) || {};
  const rows = FUND_ROWS.map(([k, label, fmt, hint, tip]) => {
    const x = V[k];
    return `<tr><td>${tipLabel(label, tip)}</td><td class="r num">${x ? fmt(x.value) : '<span class="faint">—</span>'}</td>
      <td class="r num">${x ? `${x.tenth}<div class="why">${hint}</div>` : '<span class="faint">—</span>'}</td></tr>`;
  });
  const S = d.si, now = S && S.now, ST = (S && S.tests) || {};
  if (now) {
    rows.push(`<tr><td>${tipLabel('Days to cover (short position / average daily volume)', 'Shares sold short divided by the average number of shares traded a day: how many days of normal trading short sellers would need to buy all their shares back. A high number means a crowded bet against the stock.')}</td><td class="r num">${now.dtc != null && now.dtc < 999 ? now.dtc.toFixed(1) : '—'}</td>
      <td class="r num">${now.tenth ? `${now.tenth}<div class="why">10 = most shorted</div>` : '—'}</td></tr>`);
    rows.push(`<tr><td>${tipLabel('Shares sold short' + (now.pct != null ? ', % of all shares' : ''), 'Shares that short sellers have borrowed and sold, betting the price will fall, as a share of all shares outstanding. FINRA publishes this twice a month.')}</td><td class="r num">${now.pct != null ? (now.pct * 100).toFixed(1) + '%' : shs(now.short)}</td>
      <td class="r num"><span class="faint">${shs(now.short)} shares</span></td></tr>`);
    rows.push(`<tr><td>${tipLabel('Short interest change since the report before', 'The change in shares sold short since FINRA\'s previous report, about two weeks earlier. Rising means more bets against the stock.')}</td><td class="r num">${pctTxt(now.chg, 1)}</td><td></td></tr>`);
  }
  $('fundB').innerHTML = rows.join('') || '<tr><td colspan="3" class="muted">No SEC figures matched for this symbol.</td></tr>';
  const live = ['ep', 'bp', 'sp'].some(k => V[k] && V[k].live);
  if (F && F.n) $('fundTipT').dataset.tip = `Where ${SYM} ranks among about ${F.n.toLocaleString()} liquid US stocks, in tenths from 1 to 10. The line under each number says which end is 10: for price / earnings, 10 = the cheapest tenth.`;
  const asOf = F && F.as_of ? `${live ? 'P/E, P/B and P/S at today\'s price; the rest from SEC filings as of ' : 'figures as of '}${dayLabel(F.as_of)}` : '';
  $('fundSub').textContent = [asOf, now ? `short interest settled ${dayLabel(now.date)} (FINRA)` : ''].filter(Boolean).join(' · ');
  const passed = [...((F && F.passed) || []), ...((S && S.passed) || [])];
  $('fundNote').innerHTML = `${live ? `P/E, price/book and price/sales use today's price with the last 12 months' earnings per share and sales
    and the latest book value per share (Yahoo Finance), the way brokers show them. ` : ''}The other figures come from SEC filings (XBRL), short
    interest from FINRA. "Tenth" ranks ${esc(SYM)} among about ${F ? F.n.toLocaleString() : '1,400'} liquid US stocks${live ? ' (their figures from the filings)' : ''}.
    None of these measures worked as a buy or sell signal in our tests (2017–2026).`;
}

// ---------------------------------------------------------------- what the company does (2026-11-27)
async function loadAbout() {
  let p;
  try { p = await api('/api/profile/' + encodeURIComponent(SYM)); } catch (e) { $('about').innerHTML = ''; return; }
  const what = p.kind === 'fund' ? (p.category ? 'Fund · ' + p.category : 'Fund') : [p.sector, p.industry].filter(Boolean).join(' · ');
  const facts = [what, p.hq, p.employees ? Number(p.employees).toLocaleString() + ' employees' : null].filter(Boolean);
  const site = p.website ? `<a class="chip" href="${esc(p.website)}" target="_blank" rel="noopener">${esc(p.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))} ↗</a>` : '';
  const more = p.full && p.full.length > (p.about || '').length + 30;
  $('about').innerHTML = `<div class="about-t">${esc(p.about || '')}</div>
    <div class="about-f">${facts.map(f => `<span class="chip">${esc(f)}</span>`).join('')}${site}
      ${more ? '<button class="linkbtn" id="aboutMore">Full description</button>' : ''}</div>
    <div class="about-full" id="aboutFull" hidden>${esc(p.full || '')}<div class="faint" style="margin-top:4px">Source: ${esc(p.source)}</div></div>`;
  const b = $('aboutMore');
  if (b) b.onclick = () => { const f = $('aboutFull'); f.hidden = !f.hidden; b.textContent = f.hidden ? 'Full description' : 'Hide description'; };
}

// ---------------------------------------------------------------- Wall Street analysts (2026-11-27)
const RATINGS = [['strongBuy', 'Strong buy', 'var(--up)'], ['buy', 'Buy', 'color-mix(in srgb, var(--up) 50%, transparent)'],
  ['hold', 'Hold', 'var(--faint)'], ['sell', 'Sell', 'color-mix(in srgb, var(--down) 50%, transparent)'], ['strongSell', 'Strong sell', 'var(--down)']];
function ratingBar(r) {
  const tot = RATINGS.reduce((a, [k]) => a + (r[k] || 0), 0);
  if (!tot) return '<div class="s">No ratings</div>';
  return `<div class="rbar">${RATINGS.map(([k, l, c]) => r[k] ? `<i style="flex:${r[k]};background:${c}" title="${l}: ${r[k]}"></i>` : '').join('')}</div>
    <div class="rleg">${RATINGS.map(([k, l, c]) => `<span><i style="background:${c}"></i>${l} <b>${r[k] || 0}</b></span>`).join('')}</div>`;
}
function targetBar(d) {
  const lo = Math.min(d.low, d.price), hi = Math.max(d.high, d.price), span = hi - lo || 1, at = x => ((x - lo) / span * 100).toFixed(1);
  return `<div class="tbar"><div class="tb-rng" style="left:${at(d.low)}%;width:${(at(d.high) - at(d.low)).toFixed(1)}%"></div>
      <i class="tb-px" style="left:${at(d.price)}%" title="Price now ${money(d.price)}"></i>
      <i class="tb-mean" style="left:${at(d.mean)}%" title="Average target ${money(d.mean)}"></i></div>
    <div class="tb-leg"><span>Lowest target ${money(d.low)}</span><span><i class="dotpx"></i>Price now ${money(d.price)}</span>
      <span><i class="dotmean"></i>Average target ${money(d.mean)}</span><span>Highest target ${money(d.high)}</span></div>`;
}
const ratingWord = d => (d.rating && d.rating.split(' - ')[1]) || (d.key ? d.key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : '—');
const usd = x => x == null ? '—' : '$' + x.toFixed(2);
function callCell(c) {
  const cls = c.action === 'Upgrade' ? 'up' : c.action === 'Downgrade' ? 'down' : 'muted';
  return `<span class="call ${cls}">${esc(c.action)}</span>`;
}

async function loadAnalysts() {
  let d;
  try { d = await api('/api/analysts/' + encodeURIComponent(SYM)); }
  catch (e) { $('an').innerHTML = `<div class="err">Couldn't load analyst data: ${esc(e.message)}</div>`; return; }
  if (d.fund) {
    $('an').innerHTML = `<div class="note">Wall Street analysts cover companies, not funds.${d.underlying
      ? ` This fund follows <a href="${stockHref(d.underlying)}"><b>${esc(d.underlying)}</b></a>; that page shows its analysts.` : ''}</div>`;
    return;
  }
  const up = x => (x && d.price ? x / d.price - 1 : null), parts = [];
  const R = (d.ratings || []).find(r => r.period === '0m') || (d.ratings || [])[0] || {};
  if (d.mean && d.price) {
    const u = up(d.mean);
    parts.push(`<div class="odds-top">
      <div class="tile"><div class="l">Average 12-month target</div><div class="big num">${money(d.mean)}</div>
        <div class="s"><b class="${u >= 0 ? 'up' : 'down'}">${pctTxt(u)}</b> from ${money(d.price)} now · median ${money(d.median)}</div></div>
      <div class="tile"><div class="l">Range of targets</div><div class="big num" style="font-size:21px">${money(d.low)} – ${money(d.high)}</div>
        <div class="s">${d.n || '—'} analysts with a target</div></div>
      <div class="tile"><div class="l">Average rating</div><div class="big" style="font-size:21px">${esc(ratingWord(d))}</div>
        <div class="s">${d.score ? d.score.toFixed(1) + ' on a scale of 1 (strong buy) to 5 (strong sell)' : ''}</div></div>
      <div class="tile"><div class="l">Ratings this month</div>${ratingBar(R)}</div></div>${targetBar(d)}`);
  } else parts.push('<div class="note">Yahoo Finance has no analyst price targets for this stock.</div>');

  const rc = d.record;
  if (rc && rc.n >= 5) {
    parts.push(`<div class="verdict"><b>How past targets on ${esc(SYM)} turned out.</b> ${rc.n.toLocaleString()} price targets from ${rc.firms} firms,
      set between ${dayYear(rc.from)} and ${dayYear(rc.to)}, each checked a year later: the stock reached the target at some point within
      12 months <b>${pctN(rc.hit, 0)}</b> of the time, and was past it at the 12-month mark ${pctN(rc.ended_past, 0)} of the time. The typical
      target was ${pctTxt(rc.implied_med, 0)} from the price on the day it was set; the typical actual move over the next 12 months was
      <b>${pctTxt(rc.actual_med, 0)}</b>.
      <details><summary>Year by year</summary><table class="t" style="margin-top:6px"><thead><tr><th>Year set</th><th class="r">Targets</th>
        <th class="r">Typical target vs price</th><th class="r">Typical move, next 12 months</th><th class="r">Reached within 12 months</th></tr></thead><tbody>
        ${rc.by_year.map(y => `<tr><td>${y.year}</td><td class="r num">${y.n}</td><td class="r">${pctTxt(y.implied, 0)}</td>
          <td class="r">${chg(y.actual, 0)}</td><td class="r num">${pctN(y.hit, 0)}</td></tr>`).join('')}</tbody></table></details></div>`);
  }

  const eps = d.eps || [], rev = d.revenue || [], PE = d.period_end || {};
  const monYr = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', {timeZone: 'UTC', month: 'short', year: 'numeric'});
  const perDates = p => !PE[p] ? '' : (p.endsWith('q') ? 'quarter ending ' : 'year ending ') + monYr(PE[p])
    + (p === '0q' && d.next_report ? '<br>reported ' + dayLabel(d.next_report) : '');            // dates for each period (2026-12-01)
  const est = ['0q', '+1q', '0y', '+1y'].map(p => {
    const e = eps.find(x => x.period === p) || {}, r = rev.find(x => x.period === p) || {};
    if (e.avg == null && r.avg == null) return '';
    return `<tr><td>${esc(e.label || r.label || p)}${perDates(p) ? `<div class="rng per">${perDates(p)}</div>` : ''}</td>
      <td class="r num">${usd(e.avg)}<div class="rng">${e.low != null ? usd(e.low) + ' – ' + usd(e.high) : ''}</div></td>
      <td class="r num">${usd(e.yearAgoEps)}</td><td class="r">${e.growth != null ? chg(e.growth, 0) : '—'}</td>
      <td class="r num">${r.avg != null ? compact(r.avg) : '—'}<div class="rng">${r.low != null ? compact(r.low) + ' – ' + compact(r.high) : ''}</div></td>
      <td class="r">${r.growth != null ? chg(r.growth, 0) : '—'}</td><td class="r num">${e.numberOfAnalysts ?? r.numberOfAnalysts ?? '—'}</td></tr>`;
  }).join('');
  const tr = (d.eps_trend || []).find(x => x.period === '0y');
  const trend = tr && tr.current && tr['90daysAgo'] ? `<div class="note" style="margin-top:8px">Analysts' estimate of this fiscal year's earnings
    per share${PE['0y'] ? ` (the year ending ${monYr(PE['0y'])})` : ''}: <b>${usd(tr.current)}</b> now, ${usd(tr['30daysAgo'])} a month ago and ${usd(tr['90daysAgo'])} three months ago
    (${pctTxt(tr.current / tr['90daysAgo'] - 1, 0)}).</div>` : '';
  const calls = (d.calls || []).slice(0, 12).map(c => `<tr><td class="num">${dayYear(c.date)}</td><td>${esc(c.firm || '')}</td><td>${callCell(c)}</td>
      <td>${c.from && c.from !== c.to ? `<span class="faint">${esc(c.from)} →</span> ` : ''}${esc(c.to || '')}</td>
      <td class="r num">${c.prior && c.prior !== c.target ? `<span class="faint">${money(c.prior)} →</span> ` : ''}${c.target ? money(c.target) : '—'}</td></tr>`).join('');
  parts.push(`<div class="grid2 an-grid">
    <div><h3 class="sub-h">What analysts expect the company to earn</h3>${est ? `<div class="tw"><table class="t"><thead><tr><th>Period</th>
      <th class="r">Earnings / share</th><th class="r">Year before</th><th class="r">${tipSpan('Growth', 'Earnings per share: the estimate against the same period a year earlier.')}</th><th class="r">Revenue</th><th class="r">${tipSpan('Growth', 'Revenue: the estimate against the same period a year earlier.')}</th>
      <th class="r">Analysts</th></tr></thead><tbody>${est}</tbody></table></div>${trend}` : '<div class="note">No estimates.</div>'}</div>
    <div><h3 class="sub-h">Latest calls by firm</h3>${calls ? `<div class="tw"><table class="t"><thead><tr><th>Date</th><th>Firm</th><th>Call</th>
      <th>Rating</th><th class="r">Target</th></tr></thead><tbody>${calls}</tbody></table></div>` : '<div class="note">No recent calls.</div>'}</div></div>`);

  const fc = d.forecasts || [];
  parts.push(`<h3 class="sub-h">The company's own forecasts and results</h3>` + (fc.length
    ? fc.map(f => `<div class="fc-i"><div class="time">${when(f.time)}</div><div><span class="tag">${f.kind === 'forecast' ? 'Forecast' : 'Results'}</span>
        <a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.headline)}</a>${f.summary ? `<div class="note">${esc(f.summary)}</div>` : ''}</div></div>`).join('')
    : `<div class="note">No headlines with a company forecast or results since ${dayYear(d.news_from)}.</div>`));
  parts.push(`<div class="note" style="margin-top:12px">Targets and ratings are analysts' opinions about the next 12 months, shown as information:
    this dashboard hasn't tested them as a buy/sell signal, and the record above is for ${esc(SYM)} alone (a stock that rose a lot makes past targets look
    too low; one that fell makes them look too high). Sources: Yahoo Finance (targets, ratings, estimates, each firm's calls), Alpaca's split-adjusted
    prices (the record), Benzinga headlines via Alpaca since ${dayYear(d.news_from)} (company forecasts). Updated ${when(d.updated)} ET.</div>`);
  $('an').innerHTML = parts.join('');
}

// ---------------------------------------------------------------- market details, financials, earnings (2026-12-01)
// Like a broker's stock page: open, bid and ask with sizes, last sale, high, low, volume, 52 weeks and exchange;
// market cap, P/E, EPS, dividend and beta; and the last 8 reports' earnings per share and revenue against estimates.
const big = x => x == null || isNaN(x) ? '—' : Math.abs(x) >= 1e12 ? (x / 1e12).toFixed(2) + 'T' : Math.abs(x) >= 1e9 ? (x / 1e9).toFixed(2) + 'B'
  : Math.abs(x) >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : Math.abs(x) >= 1e4 ? (x / 1e3).toFixed(1) + 'K' : Math.round(x).toLocaleString();
const livePx = () => (LQ.data[SYM] && LQ.data[SYM].p) || (S.q && S.q.last) || (S.det && S.det.last_close) || null;
const etTime = iso => iso ? new Date(iso).toLocaleTimeString('en-US', {timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', second: '2-digit'}) : '—';
S.earnView = localStorageGet('earnView') || 'eps';
async function loadDetails() {
  try {
    S.det = await api('/api/details/' + encodeURIComponent(SYM));
    drawDetails();
    if (S.hold && !S.holdPx) drawHolders();                 // the holder values need a price
  } catch (e) { $('det').innerHTML = `<div class="empty err">Couldn't load market details: ${esc(e.message)}</div>`; }
}
// bid, ask and last sale: every 3 seconds while stocks trade (incl. pre-market and after hours) and the tab is open
let qTimer = null;
async function pollQuote() {
  clearTimeout(qTimer);
  if (!document.hidden) {
    try { S.q = await api('/api/quote/' + encodeURIComponent(SYM)); drawQuote(); } catch (e) {}
  }
  qTimer = setTimeout(pollQuote, S.q && ['open', 'pre', 'post'].includes(S.q.session) ? 3000 : 60000);   // IEX quotes only 4 am - 8 pm
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) pollQuote(); });

function drawDetails() {
  const d = S.det; if (!d) return;
  const f = d.fin || {};
  const row = (l, v, t, id) => `<div class="dt-r"><span>${t ? tipSpan(l, t) : esc(l)}</span><b${id ? ` id="${id}"` : ''}>${v}</b></div>`;
  $('detSub').textContent = (d.exchange ? d.exchange + ' · ' : '') + 'bid, ask and last sale live from IEX; the rest ~15 min delayed';
  const mkt = [
    row('Open', d.open != null ? money(d.open) : '—', d.today ? "Today's opening price" : "The market hasn't opened today yet"),
    row('Bid', '—', 'The highest price a buyer is offering on IEX right now, × shares', 'dBid'),
    row('Ask', '—', 'The lowest price a seller is asking on IEX right now, × shares', 'dAsk'),
    row('Last sale', '—', 'The latest trade on IEX, × shares', 'dLast'),
    row('High', d.high != null ? money(d.high) : '—', "Today's highest price so far"),
    row('Low', d.low != null ? money(d.low) : '—', "Today's lowest price so far"),
    row('Volume', d.volume != null ? big(d.volume) : '—', 'Shares traded today on all exchanges'),
    row('Average volume', big(d.avg_volume), 'Shares traded a day: the average of the last 30 sessions'),
    row('Previous close', money(d.prev_close), "The last official closing price before today's session."),
    row('52-week high', money(d.hi52), 'The highest price of the last 52 weeks.'),
    row('52-week low', money(d.lo52), 'The lowest price of the last 52 weeks.'),
    row('Exchange', esc(d.exchange || '—'), 'Where the stock is listed.'),
  ];
  const fin = d.fund ? [
    row('Fund family', esc(f.fundFamily || '—'), 'The company that runs the fund.'),
    row('Total assets', f.totalAssets ? '$' + big(f.totalAssets) : '—', 'Money invested in the fund'),
    row('Expense ratio', f.netExpenseRatio != null ? f.netExpenseRatio.toFixed(2) + '% a year' : '—', 'The yearly fee, taken out of the fund'),
    row('Yield', f.yield != null ? pctN(f.yield, 2) : '—', 'Distributions over the last 12 months ÷ the price'),
    row('Beta, 3 years', f.beta3Year != null ? f.beta3Year.toFixed(2) : '—', 'How much it moved with the S&P 500: 1.2 means about 1.2 times as much'),
  ] : [
    row('Market cap', '—', 'Shares outstanding × the live price', 'dCap'),
    row('Shares outstanding', big(f.sharesOutstanding), 'All the shares the company has issued, held by everyone.'),
    row('P/E ratio', '—', "The live price ÷ the last 12 months' earnings per share", 'dPE'),
    row('Forward P/E', '—', "The live price ÷ analysts' estimate of earnings per share over the next 12 months", 'dFPE'),
    row('EPS, last 12 months', f.trailingEps != null ? (f.trailingEps < 0 ? '−$' : '$') + Math.abs(f.trailingEps).toFixed(2) : '—', 'Earnings per share'),
    row('Dividend yield', '—', 'The yearly dividend ÷ the live price', 'dDiv'),
    row('Beta', f.beta != null ? f.beta.toFixed(2) : '—', 'How much it moved with the S&P 500 over 5 years: 1.5 means about 1.5 times as much'),
    row('Revenue, last 12 months', f.totalRevenue ? '$' + big(f.totalRevenue) : '—', 'Total sales over the last four reported quarters.'),
    row('Profit margin', f.profitMargins != null ? pctN(f.profitMargins) : '—', 'Profit ÷ revenue over the last 12 months'),
  ];
  $('det').innerHTML = `<div class="dt-cols${d.fund ? ' fund' : ''}"><div><h3 class="sub-h dt-h">Market details</h3>${mkt.join('')}</div>
      <div><h3 class="sub-h dt-h">${d.fund ? 'Fund' : 'Financials'}</h3>${fin.join('')}</div>
      ${d.fund ? '' : '<div class="earn"><div class="earn-h"><h3 class="sub-h dt-h">Earnings</h3><div class="seg" id="earnV"></div></div><div id="earnC"></div></div>'}</div>
    <div class="note" id="dQt" style="margin-top:10px"></div>
    <div class="note" style="margin-top:4px">Sources: Alpaca (prices, volume, exchange) and Yahoo Finance (financials, estimates, revenue).</div>`;
  drawQuote(); drawEarnings();
}
function drawQuote() {
  const d = S.det, q = S.q; if (!d || !$('dBid')) return;
  const sz = n => n ? ` <span class="faint">× ${n.toLocaleString()}</span>` : '';
  $('dBid').innerHTML = q && q.bid ? money(q.bid) + sz(q.bid_size) : '—';
  $('dAsk').innerHTML = q && q.ask ? money(q.ask) + sz(q.ask_size) : '—';
  $('dLast').innerHTML = q && q.last ? money(q.last) + sz(q.last_size) : '—';
  if (q) $('dQt').innerHTML = `Bid, ask and last sale are IEX's, one exchange, in real time: quote at ${etTime(q.quote_t)}, last sale at ${etTime(q.trade_t)} ET.`
    + (q.session !== 'open' ? ' <b>Outside 9:30 am – 4:00 pm the quote can be stale or far apart:</b> check your broker\'s live quote before ordering.'
      : q.bid && q.ask ? ` The gap between them: ${money(q.ask - q.bid)} (${pctN((q.ask - q.bid) / ((q.ask + q.bid) / 2), 2)}).` : '');
  if (!$('dCap')) return;
  const f = d.fin || {}, px = livePx();
  $('dCap').textContent = f.sharesOutstanding && px ? '$' + big(f.sharesOutstanding * px) : f.marketCap ? '$' + big(f.marketCap) : '—';
  $('dPE').textContent = f.trailingEps > 0 && px ? (px / f.trailingEps).toFixed(1) : f.trailingEps != null ? 'n/a: no profit' : '—';
  $('dFPE').textContent = f.forwardEps > 0 && px ? (px / f.forwardEps).toFixed(1) : '—';
  $('dDiv').textContent = f.dividendRate === undefined ? '—' : f.dividendRate && px ? pctN(f.dividendRate / px, 2) : 'none';
}
function drawEarnings() {
  const d = S.det, box = $('earnC'); if (!d || !box) return;
  $('earnV').innerHTML = [['eps', 'EPS'], ['rev', 'Revenue']].map(([k, l]) => `<button data-k="${k}" class="${S.earnView === k ? 'on' : ''}">${l}</button>`).join('');
  $('earnV').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.earnView = b.dataset.k; localStorageSet('earnView', S.earnView); drawEarnings(); };
  box.innerHTML = S.earnView === 'rev' ? revChart(d.revenue || {}) : epsChart(d.eps || []);
}
const monYY = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', {timeZone: 'UTC', month: 'short'}) + " '" + iso.slice(2, 4);
function ticksFor(lo, hi, n = 4) { const st = niceStep((hi - lo) / n), out = []; for (let v = Math.ceil(lo / st) * st; v <= hi + 1e-9; v += st) out.push(+v.toFixed(10)); return out; }
const svgW = () => Math.round(Math.max(320, Math.min(900, ($('earnC') && $('earnC').clientWidth) || 560)));
function epsChart(rows) {
  if (!rows.length) return '<div class="empty">No earnings history for this stock.</div>';
  const W = svgW(), H = 230, pl = 52, pr = 10, pt = 14, pb = 42;
  const vals = rows.flatMap(r => [r.est, r.eps]).filter(v => v != null);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.2 || Math.abs(hi) * 0.2 || 0.1; lo -= pad; hi += pad;
  const n = rows.length, X = i => pl + (i + 0.5) * (W - pl - pr) / n, Y = v => pt + (hi - v) / (hi - lo) * (H - pt - pb);
  const usdT = v => (v < 0 ? '−$' : '$') + Math.abs(v).toFixed(2);
  let s = ticksFor(lo, hi).map(v => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="gl"/>
    <text x="${pl - 6}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end" class="ax">${usdT(v)}</text>`).join('');
  rows.forEach((r, i) => {
    const x = X(i).toFixed(1), next = r.eps == null;
    if (r.est != null) s += `<circle cx="${x}" cy="${Y(r.est).toFixed(1)}" r="6.5" class="e-est"><title>${next ? 'Next report' : 'Reported'} ${dayYear(r.date)}: estimate ${usdT(r.est)} a share</title></circle>`;
    if (!next) {
      const beat = r.est == null || r.eps >= r.est;
      s += `<circle cx="${x}" cy="${Y(r.eps).toFixed(1)}" r="6.5" class="${beat ? 'e-up' : 'e-dn'}"><title>Reported ${dayYear(r.date)}: ${usdT(r.eps)} a share`
        + (r.est != null ? ` against the ${usdT(r.est)} estimate` : '') + (r.surprise != null ? ` (${r.surprise > 0 ? '+' : ''}${r.surprise.toFixed(1)}%)` : '') + '</title></circle>';
    }
    s += `<text x="${x}" y="${H - 24}" text-anchor="middle" class="ax">${monYY(r.date)}</text>`;
    s += next ? `<text x="${x}" y="${H - 9}" text-anchor="middle" class="ax acc">next: ${new Date(r.date + 'T12:00:00Z').toLocaleDateString('en-US', {timeZone: 'UTC', month: 'short', day: 'numeric'})}</text>`
      : r.surprise != null ? `<text x="${x}" y="${H - 9}" text-anchor="middle" class="ax ${r.surprise >= 0 ? 'upf' : 'dnf'}">${r.surprise > 0 ? '+' : ''}${r.surprise.toFixed(0)}%</text>` : '';
  });
  const done = rows.filter(r => r.eps != null && r.est != null), beat = done.filter(r => r.eps >= r.est).length;
  return `<svg class="earnsvg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Earnings per share against estimates">${s}</svg>
    <div class="e-leg"><span><i class="lg-est"></i>Wall Street's estimate</span><span><i class="lg-up"></i>Actual: met or beat</span><span><i class="lg-dn"></i>Actual: missed</span></div>
    <div class="note">${done.length ? `Met or beat the estimate in <b>${beat} of the last ${done.length}</b> reports. ` : ''}Labels are report months; the % under each is the surprise against the estimate.
      None of the 6 earnings rules we tested passed (our research log).</div>`;
}
function revChart(r) {
  const q = r.q || [];
  if (!q.length) return '<div class="empty">No revenue history for this stock.</div>';
  const items = q.map(x => ({l: monYY(x.period), v: x.rev, d: x.period}));
  if (r.next_est) items.push({l: 'next (est.)', v: r.next_est, est: 1});
  const W = svgW(), H = 230, pl = 62, pr = 10, pt = 20, pb = 42;
  const hi = Math.max(...items.map(x => x.v)) * 1.15, n = items.length, bw = Math.min(56, (W - pl - pr) / n * 0.55);
  const X = i => pl + (i + 0.5) * (W - pl - pr) / n, Y = v => pt + (hi - v) / hi * (H - pt - pb);
  let s = ticksFor(0, hi).map(v => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="gl"/>
    <text x="${pl - 6}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end" class="ax">${kmb(v)}</text>`).join('');
  items.forEach((it, i) => {
    const x = X(i), y = Y(it.v), yoy = !it.est && i >= 4 ? it.v / items[i - 4].v - 1 : null;
    s += `<rect x="${(x - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${(Y(0) - y).toFixed(1)}" rx="3" class="${it.est ? 'r-est' : 'r-act'}">
        <title>${it.est ? "Wall Street's estimate for the quarter reported next" : 'Quarter ended ' + dayYear(it.d)}: ${kmb(it.v)}</title></rect>
      <text x="${x.toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle" class="ax val">${kmb(it.v)}</text>
      <text x="${x.toFixed(1)}" y="${H - 24}" text-anchor="middle" class="ax${it.est ? ' acc' : ''}">${it.l}</text>
      ${yoy != null ? `<text x="${x.toFixed(1)}" y="${H - 9}" text-anchor="middle" class="ax ${yoy >= 0 ? 'upf' : 'dnf'}">${yoy >= 0 ? '+' : ''}${(yoy * 100).toFixed(0)}% y/y</text>` : ''}`;
  });
  return `<svg class="earnsvg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Revenue each quarter">${s}</svg>
    <div class="note">Revenue each quarter (labels are the months the quarters ended; y/y: against the same quarter a year before)${r.next_est ? ", and Wall Street's average estimate for the quarter reported next (dashed)" : ''}. Source: Yahoo Finance.</div>`;
}

// ---------------------------------------------------------------- watchlist panel beside the chart (2026-12-01)
const shortName = n => String(n || '').replace(/\s+(Common Stock|Ordinary Shares|Class [A-Z] (Common Stock|Ordinary Shares|Shares|Common Shares)|American Depositary Shares|Common Shares)\b.*$/i, '');
async function loadWl() {
  try {
    S.wlRows = await api('/api/watchlist/names');
    S.wl = S.wlRows.map(r => r.sym);
    drawWl();
    lqSet(S.wl, [], SYM); lqPoll();
  } catch (e) { $('wl').innerHTML = `<div class="empty err">Couldn't load your watchlist: ${esc(e.message)}</div>`; }
}
function drawWl() {
  const rows = S.wlRows || [];
  $('wlSub').textContent = rows.length ? `${rows.length} stocks · live prices` : '';
  $('wl').innerHTML = rows.length ? `<div class="wl-list">${rows.map(r => `<a class="wl-r${r.sym === SYM ? ' cur' : ''}" href="${stockHref(r.sym)}">
      <span class="wl-s"><b>${esc(symLabel(r.sym))}</b><span class="nm">${esc(shortName(r.name))}</span></span>
      <span class="wl-p"><span class="num" data-lp="${esc(r.sym)}">—</span><span data-lc="${esc(r.sym)}" data-nd="2"></span></span></a>`).join('')}</div>`
    : '<div class="empty">Your watchlist is empty: use ☆ Add to watchlist at the top of a stock page.</div>';
  lqApply($('wl'));
}

// ---------------------------------------------------------------- options: chain + calculator (2026-12-01)
// One expiry at a time from Alpaca's free options feed (indicative prices). Click a contract to open it in the strategy
// calculator below.
S.opt = {all: false, pick: null};
const erf = x => { const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y; };
const ncdf = x => 0.5 * (1 + erf(x / Math.SQRT2));
function bsVal(cp, s, k, t, v, r) {
  if (t <= 0 || !(v > 0)) return Math.max(cp === 'c' ? s - k : k - s, 0);
  const d1 = (Math.log(s / k) + (r + v * v / 2) * t) / (v * Math.sqrt(t)), d2 = d1 - v * Math.sqrt(t);
  return cp === 'c' ? s * ncdf(d1) - k * Math.exp(-r * t) * ncdf(d2) : k * Math.exp(-r * t) * ncdf(-d2) - s * ncdf(-d1);
}
const daysTo = e => Math.max(0, Math.round((Date.parse(e + 'T16:00:00-05:00') - Date.now()) / 864e5));
const pctS = (x, d = 1) => x == null ? '—' : (x * 100).toFixed(d) + '%';
const opx = x => x == null ? '—' : x.toFixed(2);

async function loadOptions(exp) {
  $('optSum').innerHTML = '<div class="skel"></div>';
  try {
    const d = await api(`/api/options/${encodeURIComponent(SYM)}` + (exp ? `?exp=${exp}` : ''));
    S.optd = d;
    if (!S.opt.pick || S.opt.pick.exp !== d.exp) S.opt.pick = null;
    drawOptions();
  } catch (e) { $('optSum').innerHTML = `<span class="err">Couldn't load options: ${esc(e.message)}</span>`; }
}
$('optExp').onchange = e => loadOptions(e.target.value);
$('optRef').onclick = () => loadOptions(S.optd ? S.optd.exp : '');

function optSide(o, cp, k, itm) {
  if (!o) return '<td></td>'.repeat(6);
  const cells = [o.oi == null ? '—' : o.oi.toLocaleString(), o.vol ? o.vol.toLocaleString() : '<span class="faint">0</span>',
    o.delta == null ? '—' : o.delta.toFixed(2), pctS(o.iv, 0)];
  const pick = S.opt.pick && S.opt.pick.cp === cp && S.opt.pick.k === k ? ' picked' : '';
  const bidAsk = [`<td class="num px${pick}" data-pick="${cp}|${k}" title="Price this ${cp === 'c' ? 'call' : 'put'}">${opx(o.bid)}</td>`,
                  `<td class="num px${pick}" data-pick="${cp}|${k}" title="Price this ${cp === 'c' ? 'call' : 'put'}">${opx(o.ask)}</td>`];
  const meta = cells.map(c => `<td class="num${itm ? ' itm' : ''}">${c}</td>`);
  return cp === 'c' ? meta.join('') + bidAsk.join('') : bidAsk.join('') + meta.slice().reverse().join('');
}

// Calls or puts on their own, with a broker-style column set (break-even, % to break-even, the greeks, mid, change), or
// both side by side (2026-12-01).
S.optView = localStorageGet('optView') || 'c';
function drawOptView() {
  $('optView').innerHTML = [['c', 'Calls'], ['p', 'Puts'], ['both', 'Both']].map(([k, l]) => `<button data-v="${k}" class="${k === S.optView ? 'on' : ''}">${l}</button>`).join('');
}
drawOptView();
$('optView').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.optView = b.dataset.v; localStorageSet('optView', S.optView); drawOptView(); drawOptions(); };
const OPT_COLS = [['Strike', 'The price the option lets you buy (call) or sell (put) the stock at'],
  ['BE', 'Break-even at expiry: the strike plus the mid price for a call, the strike minus it for a put'],
  ['% to BE', 'How far the stock has to move by expiry for a buyer at the mid price to break even'],
  ['OI', 'Open interest: contracts outstanding at the last count'], ['Volume', 'Contracts traded in the latest session'],
  ['IV', 'Implied volatility: the yearly swing this price assumes'],
  ['Delta', 'About how much the option gains per $1 rise in the stock (negative for puts); also roughly its odds of ending in the money'],
  ['Gamma', 'How much delta changes per $1 move in the stock'],
  ['Theta', 'Value lost per day from time passing, per share (× 100 for one contract)'],
  ['Vega', 'Price change per 1-point rise in implied volatility, per share'],
  ['Mid', 'Halfway between the bid and the ask, per share'], ['Change', "The mid price against yesterday's close"],
  ['Bid', 'The best price buyers offer: what you would get selling'], ['Ask', 'The best price sellers ask: what you would pay buying']];
const gk = (v, d) => v == null ? '—' : (v < 0 ? '−' : '') + Math.abs(v).toFixed(d);
const colTh = l => `<th>${tipSpan(l, TIPS[l] || (OPT_COLS.find(x => x[0] === l) || [])[1])}</th>`;     // chain headers with explanations
const kTxt = k => k % 1 ? k.toFixed(2) : String(k);

function drawOptions() {
  const d = S.optd; if (!d) return;
  if (!d.expiries.length) { $('optSum').textContent = d.note || 'No listed options.'; $('optH').innerHTML = ''; $('optB').innerHTML = ''; return; }
  $('optExp').innerHTML = d.expiries.map(e => `<option value="${e}" ${e === d.exp ? 'selected' : ''}>${dayYear(e)} · ${daysTo(e)} days</option>`).join('');
  const lo = d.em ? d.spot * (1 - d.em) : null, hi = d.em ? d.spot * (1 + d.em) : null;
  const pcr = d.call_vol ? d.put_vol / d.call_vol : null, pcoi = d.call_oi ? d.put_oi / d.call_oi : null;
  $('optSum').innerHTML = `Expires <b>${dayYear(d.exp)}</b> (${d.days} days). ${d.em ? `The options price in a move of <b>±${pctS(d.em)}</b>
      (${money(lo)} – ${money(hi)}) by then: the $${d.atm} call and put together cost ${money(d.straddle)} a share.` : ''}
    <span class="faint">Put/call volume today ${pcr == null ? '—' : pcr.toFixed(2)} · open interest ${pcoi == null ? '—' : pcoi.toFixed(2)}${d.oi_date ? ' (as of ' + dayYear(d.oi_date) + ')' : ''}
    · ${SYM} ${money(d.spot)} ${d.spot_src === 'close' ? '(last close)' : '(live)'} · prices are per share; one contract is 100 shares</span>`;
  let rows = d.rows;
  if (!S.opt.all) {                                       // the 12 strikes on each side of the price
    const i = rows.findIndex(r => r.k >= d.spot), at = i < 0 ? rows.length : i;
    rows = rows.slice(Math.max(0, at - 12), at + 12);
  }
  const spotRow = n => `<tr class="spotrow"><td colspan="${n}">${esc(SYM)} is at ${money(d.spot)}${d.spot_src === 'close' ? ' (last close)' : ''}</td></tr>`;
  let spotDone = false, html = '';
  if (S.optView === 'both') {
    $('optH').innerHTML = `<tr><th colspan="6" class="oc-h up">Calls · a bet the price ends above the strike</th><th class="k">Strike</th>
        <th colspan="6" class="oc-h down">Puts · a bet the price ends below the strike</th></tr>
      <tr>${['Open int.', 'Volume', 'Delta', 'IV', 'Bid', 'Ask'].map(colTh).join('')}<th class="k"></th>
        ${['Bid', 'Ask', 'IV', 'Delta', 'Volume', 'Open int.'].map(colTh).join('')}</tr>`;
    for (const r of rows) {
      if (!spotDone && r.k >= d.spot) { html += spotRow(13); spotDone = true; }
      html += `<tr>${optSide(r.c, 'c', r.k, r.k < d.spot)}<td class="k">${kTxt(r.k)}</td>${optSide(r.p, 'p', r.k, r.k > d.spot)}</tr>`;
    }
    if (!spotDone) html += spotRow(13);
  } else {
    const cp = S.optView, call = cp === 'c';
    $('optH').innerHTML = `<tr>${OPT_COLS.map(([l, t], i) => `<th${i === 0 ? ' class="k"' : ''}>${tipSpan(l, t)}</th>`).join('')}</tr>`;
    for (const r of rows.filter(x => x[cp]).slice().reverse()) {     // highest strike first
      if (!spotDone && r.k <= d.spot) { html += spotRow(14); spotDone = true; }
      const o = r[cp], itm = call ? r.k < d.spot : r.k > d.spot, m = o.mid;
      const be = m != null ? (call ? r.k + m : r.k - m) : null;
      const pick = S.opt.pick && S.opt.pick.cp === cp && S.opt.pick.k === r.k ? ' picked' : '';
      html += `<tr class="orow${itm ? ' itm' : ''}${pick}" data-pick="${cp}|${r.k}" title="Click to price buying the $${kTxt(r.k)} ${call ? 'call' : 'put'}${itm ? ' (in the money)' : ''}">
        <td class="k">${kTxt(r.k)}</td><td class="num">${be == null ? '—' : opx(be)}</td>
        <td class="num">${be == null ? '—' : pctTxt(be / d.spot - 1, 2)}</td>
        <td class="num">${o.oi == null ? '—' : o.oi.toLocaleString()}</td><td class="num">${o.vol ? o.vol.toLocaleString() : '<span class="faint">0</span>'}</td>
        <td class="num">${pctS(o.iv, 1)}</td><td class="num">${gk(o.delta, 3)}</td><td class="num">${gk(o.gamma, 4)}</td>
        <td class="num">${gk(o.theta, 3)}</td><td class="num">${gk(o.vega, 3)}</td><td class="num b">${opx(m)}</td>
        <td class="num">${o.chg == null ? '<span class="faint">—</span>' : `<span class="${o.chg > 0 ? 'up' : o.chg < 0 ? 'down' : ''}">${pctTxt(o.chg, 1)}</span>`}</td>
        <td class="num px">${opx(o.bid)}</td><td class="num px">${opx(o.ask)}</td></tr>`;
    }
    if (!spotDone) html += spotRow(14);
  }
  $('optB').innerHTML = html;
  $('optMore').innerHTML = d.rows.length > rows.length || S.opt.all
    ? `<button class="linkbtn" id="optAll">${S.opt.all ? 'Show the 24 strikes nearest the price' : `Show all ${d.rows.length} strikes within 15% of the price`}</button>` : '';
  const b = $('optAll'); if (b) b.onclick = () => { S.opt.all = !S.opt.all; drawOptions(); };
}
$('optB').onclick = e => {                                 // a contract opens in the strategy calculator (2026-12-02)
  const c = e.target.closest('[data-pick]'); if (!c) return;
  const [cp, k] = c.dataset.pick.split('|');
  S.opt.pick = {cp, k: +k, exp: S.optd.exp};
  drawOptions();
  scOpen(cp, +k, S.optd.exp);
  $('scCard').scrollIntoView({block: 'start', behavior: 'smooth'});
};

// ---------------------------------------------------------------- strategy calculator (2026-12-02)
// What 15 common option strategies on this stock could make or lose, priced from its option quotes: each leg at its
// bid or ask (or the middle), valued on any day up to expiry with Black-Scholes at the leg's own implied volatility.
// A leg is [buy +1 / sell -1, 'c' call / 'p' put / 's' 100 shares a contract, strike steps from the price, 'far' for
// the long-dated expiry]. One step is 0.6 of the move the options price in to expiry, kept between 2% and 8%.
const SC = {
  long_call: ['Long call', 'Buy a call. It profits if the stock ends above the strike plus what you paid; the most you can lose is what you paid.', [[1, 'c', 0]]],
  long_put: ['Long put', 'Buy a put. It profits if the stock ends below the strike minus what you paid; the most you can lose is what you paid.', [[1, 'p', 0]]],
  short_call: ['Short call', 'Sell a call and keep the premium if the stock stays below the strike. If it rises, the loss has no limit.', [[-1, 'c', 1]]],
  short_put: ['Short put', 'Sell a put and keep the premium if the stock stays above the strike. If it falls, you may have to buy 100 shares a contract at the strike.', [[-1, 'p', -1]]],
  bull_call: ['Bull call spread', 'Buy a call and sell a higher one: a cheaper bet on a rise, with the gain capped at the higher strike.', [[1, 'c', 0], [-1, 'c', 1]]],
  bear_call: ['Bear call spread', 'Sell a call and buy a higher one as protection: you collect a credit and keep it if the stock stays below the lower strike.', [[-1, 'c', 1], [1, 'c', 2]]],
  bull_put: ['Bull put spread', 'Sell a put and buy a lower one as protection: you collect a credit and keep it if the stock stays above the higher strike.', [[-1, 'p', -1], [1, 'p', -2]]],
  bear_put: ['Bear put spread', 'Buy a put and sell a lower one: a cheaper bet on a fall, with the gain capped at the lower strike.', [[1, 'p', 0], [-1, 'p', -1]]],
  straddle: ['Long straddle', 'Buy a call and a put at the same strike: it profits from a big move either way and loses if the stock stays still.', [[1, 'c', 0], [1, 'p', 0]]],
  strangle: ['Long strangle', 'Buy a call above the price and a put below it: cheaper than a straddle, but it needs a bigger move.', [[1, 'c', 1], [1, 'p', -1]]],
  iron_condor: ['Iron condor', 'Sell a put spread and a call spread: you collect a credit and keep it if the stock stays between the two sold strikes.', [[1, 'p', -2], [-1, 'p', -1], [-1, 'c', 1], [1, 'c', 2]]],
  iron_fly: ['Iron butterfly', 'Sell a call and a put at the same strike, and buy one of each further out as protection: the most credit if the stock ends at the middle strike.', [[1, 'p', -1], [-1, 'p', 0], [-1, 'c', 0], [1, 'c', 1]]],
  covered_call: ['Covered call', 'Own 100 shares a contract and sell a call: extra income, but any rise above the strike goes to the call buyer.', [[1, 's'], [-1, 'c', 1]]],
  csp: ['Cash-secured put', 'Sell a put with the cash set aside to buy the shares: you are paid to wait, and you buy at the strike if the stock falls below it.', [[-1, 'p', -1]]],
  pmcc: ["Poor man's covered call", 'Buy a long-dated call deep in the money instead of the shares, and sell a short-dated call against it: a covered call for less money.', [[1, 'c', -3, 'far'], [-1, 'c', 1]]],
};
const SC_GROUPS = [['Single option', ['long_call', 'long_put', 'short_call', 'short_put']], ['Vertical spreads', ['bull_call', 'bear_call', 'bull_put', 'bear_put']],
  ['Bets on a move', ['straddle', 'strangle', 'iron_condor', 'iron_fly']], ['Income', ['covered_call', 'csp', 'pmcc']]];
S.sc = {strat: SC[localStorageGet('scStrat')] ? localStorageGet('scStrat') : 'long_call', fill: 'ba', qty: 1, chains: {}, d: null, far: null, legs: null, day: 0, pin: null};

const scSign = v => (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v));
const nearestK = (ks, x) => ks.reduce((b, k) => Math.abs(k - x) < Math.abs(b - x) ? k : b, ks[0]);
const scStrikes = (ch, t) => ch.rows.filter(r => r[t] && (r[t].mid || r[t].bid || r[t].ask || r[t].last)).map(r => r.k);
const scChainOf = l => l.far ? S.sc.far : S.sc.d;
const scQuote = l => { const ch = scChainOf(l), r = ch && ch.rows.find(x => x.k === l.k); return (r && r[l.t]) || null; };
function scATM(ch) {                                       // the implied volatility at the strike nearest the price
  const rows = ch.rows.filter(r => (r.c && r.c.iv) || (r.p && r.p.iv));
  if (!rows.length) return null;
  const r = rows.reduce((b, x) => Math.abs(x.k - ch.spot) < Math.abs(b.k - ch.spot) ? x : b);
  const v = [r.c && r.c.iv, r.p && r.p.iv].filter(x => x > 0);
  return v.reduce((a, x) => a + x, 0) / v.length;
}
function ivFrom(cp, s, k, T, r, p) {                       // the volatility that makes Black-Scholes match a price
  if (!(p > 0) || bsVal(cp, s, k, T, 5, r) < p) return null;
  let lo = 0.005, hi = 5;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (bsVal(cp, s, k, T, m, r) > p) hi = m; else lo = m; }
  return (lo + hi) / 2;
}
function bsGreeks(cp, s, k, T, v, r) {                     // per share: delta, gamma, theta a day, vega per 1 point of IV
  if (T <= 0 || !(v > 0)) return {d: (cp === 'c' ? s > k : s < k) ? (cp === 'c' ? 1 : -1) : 0, g: 0, th: 0, ve: 0};
  const sq = Math.sqrt(T), d1 = (Math.log(s / k) + (r + v * v / 2) * T) / (v * sq), d2 = d1 - v * sq;
  const pdf = Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI), disc = r * k * Math.exp(-r * T);
  const th = -s * pdf * v / (2 * sq) + (cp === 'c' ? -disc * ncdf(d2) : disc * ncdf(-d2));
  return {d: cp === 'c' ? ncdf(d1) : ncdf(d1) - 1, g: pdf / (s * v * sq), th: th / 365, ve: s * pdf * sq / 100};
}

function scChain(exp, span) {
  const key = (exp || '') + '|' + (span || '');
  if (!S.sc.chains[key]) S.sc.chains[key] = api(`/api/options/${encodeURIComponent(SYM)}?exp=${encodeURIComponent(exp || '')}${span ? '&span=' + span : ''}`)
    .catch(e => { delete S.sc.chains[key]; throw e; });
  return S.sc.chains[key];
}
const scNeedsFar = () => SC[S.sc.strat][2].some(l => l[3] === 'far');
const scFarChoices = d => [...d.expiries, ...(d.later || [])].filter(e => daysTo(e) >= Math.max(60, d.days + 30));
async function scLoad(exp, keep, farExp) {
  S.sc.started = true;
  if (!S.sc.d) $('scCtl').innerHTML = '<div class="skel"></div>';
  try {
    const d = await scChain(exp);
    S.sc.d = d;
    if (!d.expiries.length) {
      $('scCtl').innerHTML = `<span class="faint">${esc(d.note || 'No listed options for ' + SYM + '.')}</span>`;
      ['scLegs', 'scTiles', 'scChartBox', 'scTable', 'scNote'].forEach(id => { $(id).innerHTML = ''; });
      return;
    }
    if (scNeedsFar()) {
      const ok = scFarChoices(d);
      const fe = farExp && ok.includes(farExp) ? farExp : (S.sc.far && ok.includes(S.sc.far.exp) ? S.sc.far.exp : ok[ok.length - 1]);
      S.sc.far = fe ? await scChain(fe, 0.4) : null;
    } else S.sc.far = null;
    scLegs(keep);
    scDraw();
  } catch (e) { $('scCtl').innerHTML = `<span class="err">Couldn't load option prices: ${esc(e.message)}</span>`; }
}
function scOpen(cp, k, exp) {                              // from a click in the chain: buying that call or put
  S.sc.strat = cp === 'c' ? 'long_call' : 'long_put';
  S.sc.pin = k; S.sc.legs = null;
  scLoad(exp);
}

function scLegs(keep) {                                    // the strategy's legs on this chain's strikes
  const d = S.sc.d, def = SC[S.sc.strat][2], old = keep && S.sc.legs && S.sc.legs.length === def.length ? S.sc.legs : null;
  const step = Math.min(0.08, Math.max(0.02, (d.em || 0.08) * 0.6));
  const legs = def.map(([a, t, m, far], i) => {
    const ch = far ? S.sc.far : d, leg = {a, t, m: m || 0, far: !!far, exp: ch ? ch.exp : d.exp, days: ch ? ch.days : d.days, k: null, px: null};
    if (t === 's' || !ch) return leg;
    const ks = scStrikes(ch, t);
    if (!ks.length) return leg;
    if (old && old[i] && old[i].k != null) leg.k = nearestK(ks, old[i].k);
    else if (S.sc.pin != null && def.length === 1) leg.k = nearestK(ks, S.sc.pin);
    else if (far) {                                        // deep in the money: the call nearest a delta of 0.80
      const rows = ch.rows.filter(r => r.c && r.c.delta != null && ks.includes(r.k));
      leg.k = rows.length ? rows.reduce((b, r) => Math.abs(r.c.delta - 0.8) < Math.abs(b.c.delta - 0.8) ? r : b).k : nearestK(ks, d.spot * (1 + m * step));
    } else leg.k = nearestK(ks, d.spot * (1 + m * step));
    return leg;
  });
  if (!old) for (const t of ['c', 'p']) for (const far of [false, true]) {     // a spread needs two different strikes
    const g = legs.filter(l => l.t === t && l.far === far && l.k != null).sort((x, y) => x.m - y.m), ch = far ? S.sc.far : d;
    if (!ch) continue;
    const ks = scStrikes(ch, t);
    for (let i = 1; i < g.length; i++) if (g[i].m > g[i - 1].m && g[i].k <= g[i - 1].k) {
      const up = ks.find(k => k > g[i - 1].k); if (up != null) g[i].k = up;
    }
  }
  S.sc.pin = null; S.sc.legs = legs; S.sc.day = 0;
}

function scFill(l) {                                       // the price per share each leg trades at
  if (l.t === 's') return S.sc.d.spot;
  if (l.px != null) return l.px;                           // a price typed in by hand
  const o = scQuote(l) || {}, mid = o.mid || o.last || null;
  if (S.sc.fill === 'mid') return mid;
  return l.a > 0 ? (o.ask || mid) : (o.bid != null ? o.bid : mid);
}
function scIV(l) {
  const o = scQuote(l) || {}, ch = scChainOf(l);
  if (o.iv > 0) return o.iv;
  const p = o.mid || o.last;
  return (p && ivFrom(l.t, ch.spot, l.k, Math.max(l.days, 0.5) / 365, ch.rate || 0.04, p)) || scATM(ch) || 0.3;
}
const scVal = (l, s, t) => l.t === 's' ? s
  : (l.days - t <= 0 ? Math.max(l.t === 'c' ? s - l.k : l.k - s, 0) : bsVal(l.t, s, l.k, (l.days - t) / 365, l.iv, l.r));
const scPL = (L, s, t) => L.reduce((a, l) => a + l.a * l.n * (scVal(l, s, t) - (l.fill || 0)), 0);

function scMetrics(L) {
  const d = S.sc.d, s0 = d.spot, r = d.rate || 0.04, opt = L.filter(l => l.t !== 's');
  const T = Math.min(...opt.map(l => l.days)), n = S.sc.qty * 100;
  const net = L.reduce((a, l) => a + l.a * l.n * (l.fill || 0), 0);                 // + = paid at the start
  const top = Math.max(s0, ...opt.map(l => l.k)) * 3, N = 3000;
  const xs = [...Array.from({length: N + 1}, (_, i) => Math.max(top * i / N, 1e-6)), ...opt.map(l => l.k)].sort((a, b) => a - b);
  const pl = xs.map(x => scPL(L, x, T));
  const slope = (scPL(L, top * 1.5, T) - scPL(L, top, T)) / (top * 0.5);            // $ per $1 rise beyond the grid
  const unlimUp = slope > 0.5, unlimDn = slope < -0.5;
  const maxP = unlimUp ? Infinity : Math.max(...pl), maxL = unlimDn ? Infinity : -Math.min(...pl);
  const bes = [];
  for (let i = 1; i < xs.length; i++) {
    const a = pl[i - 1], b = pl[i];
    if ((a < 0 && b >= 0) || (a >= 0 && b < 0)) {
      const x = b === a ? xs[i] : xs[i - 1] + (0 - a) * (xs[i] - xs[i - 1]) / (b - a);
      if (x > s0 * 0.02 && !bes.some(y => Math.abs(y - x) < s0 * 0.001)) bes.push(x);
    }
  }
  const sigma = scATM(d) || 0.3, tau = Math.max(T, 0.5) / 365, mu = Math.log(s0) + (r - sigma * sigma / 2) * tau, sd = sigma * Math.sqrt(tau);
  const cdf = x => ncdf((Math.log(x) - mu) / sd);
  let pop = 0;                                             // the chance of a profit at expiry under the options' own pricing
  for (let i = 1; i < xs.length; i++) {
    const w = (pl[i - 1] > 0) + (pl[i] > 0);
    if (w) pop += w / 2 * (cdf(xs[i]) - cdf(xs[i - 1]));
  }
  if (pl[pl.length - 1] > 0) pop += 1 - cdf(xs[xs.length - 1]);
  const g = {d: 0, g: 0, th: 0, ve: 0};                    // the position's greeks now
  for (const l of L) {
    if (l.t === 's') { g.d += l.a * l.n; continue; }
    const x = bsGreeks(l.t, s0, l.k, Math.max(l.days, 0.5) / 365, l.iv, r);
    g.d += l.a * l.n * x.d; g.g += l.a * l.n * x.g; g.th += l.a * l.n * x.th; g.ve += l.a * l.n * x.ve;
  }
  return {T, net, maxP, maxL, unlimUp, unlimDn, bes: bes.slice(0, 3), pop, sigma, sd, g, n, strikes: opt.map(l => l.k)};
}

function scDraw() {
  const d = S.sc.d, legs = S.sc.legs; if (!d || !legs) return;
  const def = SC[S.sc.strat], qty = S.sc.qty, n = qty * 100, r = d.rate || 0.04;
  const L = legs.map(l => Object.assign({}, l, {n, fill: scFill(l), iv: l.t === 's' ? 0 : scIV(l), r}));
  const m = scMetrics(L);
  S.sc.L = L; S.sc.m = m;
  // controls
  const opts = SC_GROUPS.map(([g, ks]) => `<optgroup label="${g}">${ks.map(k => `<option value="${k}" ${k === S.sc.strat ? 'selected' : ''}>${SC[k][0]}</option>`).join('')}</optgroup>`).join('');
  const exps = d.expiries.map(e => `<option value="${e}" ${e === d.exp ? 'selected' : ''}>${dayYear(e)} · ${daysTo(e)} days</option>`).join('');
  const warn = [];
  L.forEach(l => { if (l.t !== 's' && (l.k == null || !(l.fill > 0))) warn.push(`No price for the ${l.k == null ? '' : '$' + kTxt(l.k) + ' '}${l.t === 'c' ? 'call' : 'put'} right now: it counts as $0 until you type one in.`); });
  for (const t of ['c', 'p']) {
    const g = L.filter(l => l.t === t && !l.far && l.k != null).sort((x, y) => x.m - y.m);
    for (let i = 1; i < g.length; i++) if (g[i].m > g[i - 1].m && g[i].k <= g[i - 1].k)
      warn.push(`The ${t === 'c' ? 'call' : 'put'} strikes are out of the usual order for a ${def[0].toLowerCase()}: the results are for the legs as entered.`);
  }
  if (S.sc.far && S.sc.far.days <= d.days) warn.push('The long call should expire after the call you sell.');
  if (scNeedsFar() && !S.sc.far) warn.push('No expiry far enough out for the long-dated call.');
  $('scCtl').innerHTML = `<div class="sc-ctl">
      <label>Strategy <select class="sel" id="scStrat">${opts}</select></label>
      <label>Expiry <select class="sel" id="scExp">${exps}</select></label>
      <label>Contracts <input class="sel sc-qty" id="scQty" type="number" min="1" max="100" step="1" value="${qty}"></label>
      <span class="seg" id="scFill"><button data-f="ba" class="${S.sc.fill === 'ba' ? 'on' : ''}" data-tip-h="Bid/ask" data-tip="Buy at the ask and sell at the bid: what you would pay and get with market orders.">Bid/ask</button><button data-f="mid" class="${S.sc.fill === 'mid' ? 'on' : ''}" data-tip-h="Mid" data-tip="Every leg at the middle of its bid and ask: what a patient limit order might get.">Mid</button></span>
      <button class="icon-btn" id="scRef" data-tip-h="Refresh" data-tip="Get the latest option prices.">↻</button>
    </div>
    <div class="note sc-desc"><b>${def[0]}.</b> ${def[1]}</div>${warn.length ? `<div class="note sc-warn">${warn.map(esc).join(' ')}</div>` : ''}`;
  // legs
  const kOpts = l => scStrikes(scChainOf(l), l.t).map(k => `<option value="${k}" ${k === l.k ? 'selected' : ''}>${kTxt(k)}</option>`).join('');
  const farOpts = () => scFarChoices(d).map(e => `<option value="${e}" ${S.sc.far && e === S.sc.far.exp ? 'selected' : ''}>${dayYear(e)} · ${daysTo(e)} days</option>`).join('');
  const th = (l, t, cls = 'r') => `<th class="${cls}">${tipSpan(l, t)}</th>`;
  $('scLegs').innerHTML = `<table class="t sc-legs"><thead><tr>${th('Leg', 'What you buy or sell, per the strategy.', '')}${th('Expiry', 'When the option expires.', '')}
      ${th('Strike', 'The price the option lets its owner buy (call) or sell (put) the stock at. Pick another to change the strategy.')}
      ${th('Bid', 'What buyers pay now, per share.')}${th('Ask', 'What sellers ask now, per share.')}
      ${th('Your price', 'The price per share used here: the ask when buying and the bid when selling (or the middle). Type your own to try another fill.')}
      ${th('IV', 'Implied volatility: the yearly swing this price assumes. Used to value the option before expiry.')}
      ${th('Delta', 'About how much the leg gains per $1 rise in the stock, per share.')}
      ${th('Cash', 'Money paid (−) or received (+) for this leg, for all contracts.')}</tr></thead><tbody>
    ${L.map((l, i) => {
      const o = scQuote(l) || {}, cash = -l.a * l.n * (l.fill || 0);
      if (l.t === 's') return `<tr><td><b class="up">Buy</b> ${n.toLocaleString()} shares</td><td class="faint">—</td><td class="r num">—</td>
        <td class="r num" colspan="3">${money(d.spot)} a share${d.spot_src === 'close' ? ' (last close)' : ''}</td><td class="r num">—</td><td class="r num">1.00</td>
        <td class="r num down">${scSign(cash)}</td></tr>`;
      const word = (l.t === 'c' ? 'call' : 'put') + (qty > 1 ? 's' : '');
      return `<tr><td><b class="${l.a > 0 ? 'up' : 'down'}">${l.a > 0 ? 'Buy' : 'Sell'}</b> ${qty} ${word}</td>
        <td>${l.far ? `<select class="sel" id="scFar">${farOpts()}</select>` : `${dayYear(l.exp)} · ${l.days} days`}</td>
        <td class="r"><select class="sel sc-k" data-i="${i}">${kOpts(l)}</select></td>
        <td class="r num">${opx(o.bid)}</td><td class="r num">${opx(o.ask)}</td>
        <td class="r"><input class="sel sc-px${legs[i].px != null ? ' custom' : ''}" data-i="${i}" type="number" min="0" step="0.01" value="${l.fill != null ? l.fill.toFixed(2) : ''}"></td>
        <td class="r num">${pctS(l.iv, 1)}</td><td class="r num">${gk(o.delta, 2)}</td>
        <td class="r num ${cash > 0 ? 'up' : cash < 0 ? 'down' : ''}">${scSign(cash)}</td></tr>`;
    }).join('')}
    <tr class="sc-net"><td colspan="8">${m.net > 0 ? 'You pay' : 'You collect'} (${qty} contract${qty > 1 ? 's' : ''}, before fees)</td>
      <td class="r num ${m.net > 0 ? 'down' : 'up'}">${scSign(-m.net)}</td></tr></tbody></table>`;
  // the key numbers
  const st = S.sc.strat, short = L.find(l => l.a < 0 && l.t !== 's');
  let tied = null, tiedS = '';
  if (st === 'csp' || st === 'short_put') { tied = short.k * n; tiedS = st === 'csp' ? 'cash set aside to buy the shares at the strike' : 'if secured with cash; a margin account can need less'; }
  else if (st === 'short_call') tiedS = 'needs a margin account: the risk has no limit';
  else if (m.net > 0) { tied = m.net; tiedS = st === 'covered_call' ? 'the shares, less the call premium' : 'what you pay up front'; }
  else if (isFinite(m.maxL)) { tied = m.maxL; tiedS = 'the most you can lose, held by your broker'; }
  const s0 = d.spot, ror = isFinite(m.maxP) && isFinite(m.maxL) && m.maxL > 0 ? m.maxP / m.maxL : null;
  const tile = (l, tip, v, s, cls = '') => `<div class="tile"><div class="l">${tipSpan(l, tip)}</div><div class="big num ${cls}">${v}</div><div class="s">${s}</div></div>`;
  const expDay = dayYear(L.find(l => l.t !== 's' && l.days === m.T).exp);
  const g = m.g;
  $('scTiles').innerHTML = `<div class="odds-top">
      ${m.net > 0 ? tile('You pay', 'The cash out at the start, for all contracts, before fees.', money(m.net), `${qty} contract${qty > 1 ? 's' : ''} · ${S.sc.fill === 'mid' ? 'at mid prices' : 'buying at the ask, selling at the bid'}`)
        : tile('You collect', 'The cash in at the start, for all contracts, before fees.', money(-m.net), `${qty} contract${qty > 1 ? 's' : ''} · ${S.sc.fill === 'mid' ? 'at mid prices' : 'buying at the ask, selling at the bid'}`, 'up')}
      ${tile('Max profit', 'The most the position can make by the first expiry.', m.unlimUp ? 'No limit' : scSign(m.maxP), m.unlimUp ? 'the higher the stock, the more' : ror != null ? `${pctS(ror, 0)} of the most you can lose` : 'at expiry', 'up')}
      ${tile('Max loss', 'The most the position can lose by the first expiry.', m.unlimDn ? 'No limit' : scSign(-m.maxL), m.unlimDn ? 'the higher the stock, the more' : `at expiry, ${expDay}`, 'down')}
      ${tile('Break-even', 'Where the stock has to be at expiry for the position to make $0.', m.bes.length ? m.bes.map(b => money(b)).join(' · ') : '—',
        m.bes.length ? m.bes.map(b => pctTxt(b / s0 - 1, 1)).join(' · ') + ` from ${money(s0)}` : 'no break-even at expiry')}
      ${tile('Chance of profit', "The chance the stock ends where the position makes money, from the options' own implied volatility: what the market is pricing, not a forecast.", pctS(m.pop, 0), `market-implied, at expiry (IV ${pctS(m.sigma, 0)})`)}
      ${tile('Money tied up', 'Cash or collateral the position needs while it is open.', tied == null ? '—' : money(tied), tiedS)}
    </div>
    <div class="sc-greeks">Position now:
      <span>${tipSpan('Delta', 'How much the whole position gains per $1 rise in the stock, in dollars: like owning that many shares.')} <b>${(g.d >= 0 ? '+' : '−') + Math.abs(g.d).toFixed(0)}</b> (moves like ${Math.abs(Math.round(g.d))} share${Math.abs(Math.round(g.d)) === 1 ? '' : 's'} ${g.d >= 0 ? 'owned' : 'sold short'})</span>
      <span>${tipSpan('Theta', 'What the position gains or loses each day from time passing, if nothing else changes.')} <b>${scSign(g.th)}</b> a day</span>
      <span>${tipSpan('Vega', 'What the position gains or loses if implied volatility rises 1 point.')} <b>${scSign(g.ve)}</b> per IV point</span>
      <span>${tipSpan('Gamma', 'How much the position delta changes per $1 move in the stock.')} <b>${(g.g >= 0 ? '+' : '−') + Math.abs(g.g).toFixed(1)}</b> delta per $1</span></div>`;
  // the chart and the day slider
  S.sc.day = Math.min(S.sc.day, m.T);
  $('scChartBox').innerHTML = `<div class="sc-day">${tipSpan('Value on', 'Profit or loss if you closed the position on this day, at today\'s implied volatility.')}
      <b id="scDayLbl"></b><input type="range" id="scDay" min="0" max="${m.T}" step="1" value="${S.sc.day}" ${m.T ? '' : 'disabled'}></div>
    <div class="sc-chart" id="scChart"></div><div class="note" id="scLegend"></div>`;
  scDrawChart();
  $('scNote').innerHTML = `Option prices are Alpaca's free indicative quotes (close to, not exactly, the exchanges'). Values before expiry are Black-Scholes
    estimates at today's implied volatility and a ${pctS(r, 0)} interest rate; real prices also move when volatility changes. Fees and dividends are left out,
    and US stock options can be assigned early, most often just before a dividend. A what-if tool, not a signal: see what our tests found about trading options above.`;
}

function scDayWord(t) {
  const dt = new Date(Date.now() + t * 864e5).toLocaleDateString('en-US', {timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric'});
  return t === 0 ? `today, ${dt}` : `${dt}, in ${t} day${t > 1 ? 's' : ''}`;
}
function niceTicks(lo, hi, n) {
  const raw = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map(x => x * mag).find(x => x >= raw) || raw;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}
const kUsd = v => (v > 0 ? '+' : v < 0 ? '−' : '') + '$' + (Math.abs(v) >= 1e4 ? (Math.abs(v) / 1e3).toFixed(0) + 'K' : Math.abs(v) >= 1e3 ? (Math.abs(v) / 1e3).toFixed(1) + 'K' : Math.round(Math.abs(v)));

function scDrawChart() {
  const L = S.sc.L, m = S.sc.m, d = S.sc.d; if (!L || !m) return;
  const s0 = d.spot, T = m.T, t = S.sc.day, expDay = dayYear(L.find(l => l.t !== 's' && l.days === T).exp);
  $('scDayLbl').textContent = t >= T ? `expiry, ${expDay}` : scDayWord(t);
  const W = Math.round(Math.max(420, Math.min(1500, ($('scCard').clientWidth || 900) - 56))), H = 300, pl = 66, pr = 14, pt = 12, pb = 28;
  const sd = Math.max(m.sd, 0.03);
  let x0 = s0 * Math.exp(-2.2 * sd), x1 = s0 * Math.exp(2.2 * sd);
  for (const k of [...m.strikes, ...m.bes]) { x0 = Math.min(x0, k * 0.97); x1 = Math.max(x1, k * 1.03); }
  const N = 240, xs = Array.from({length: N + 1}, (_, i) => x0 + (x1 - x0) * i / N);
  const ex = xs.map(x => scPL(L, x, T)), on = t < T ? xs.map(x => scPL(L, x, t)) : null;
  let lo = Math.min(0, ...ex, ...(on || [])), hi = Math.max(0, ...ex, ...(on || []));
  const pad = (hi - lo) * 0.08 || 50; lo -= pad; hi += pad;
  const X = x => pl + (x - x0) / (x1 - x0) * (W - pl - pr), Y = v => pt + (hi - v) / (hi - lo) * (H - pt - pb);
  const pts = arr => arr.map((v, i) => `${X(xs[i]).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  const y0 = Y(0);
  const yt = niceTicks(lo, hi, 5), xt = niceTicks(x0, x1, 7);
  const vline = (x, color, dash) => `<line x1="${X(x).toFixed(1)}" x2="${X(x).toFixed(1)}" y1="${pt}" y2="${H - pb}" style="stroke:${color}" stroke-dasharray="${dash}"/>`;
  $('scChart').innerHTML = `<svg class="pay" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Profit or loss against the stock price">
      <defs><clipPath id="scUp"><rect x="0" y="0" width="${W}" height="${y0}"/></clipPath><clipPath id="scDn"><rect x="0" y="${y0}" width="${W}" height="${H - y0}"/></clipPath></defs>
      ${yt.map(v => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" style="stroke:var(--line)"/><text x="${pl - 6}" y="${Y(v) + 4}" text-anchor="end" style="fill:var(--muted);font-size:10px">${kUsd(v)}</text>`).join('')}
      ${xt.map(x => `<text x="${X(x)}" y="${H - 9}" text-anchor="middle" style="fill:var(--muted);font-size:10px">$${x < 10 ? x.toFixed(2) : x.toLocaleString('en-US', {maximumFractionDigits: 1})}</text>`).join('')}
      <polygon points="${X(x0)},${y0} ${pts(ex)} ${X(x1)},${y0}" clip-path="url(#scUp)" style="fill:var(--upbg)"/>
      <polygon points="${X(x0)},${y0} ${pts(ex)} ${X(x1)},${y0}" clip-path="url(#scDn)" style="fill:var(--downbg)"/>
      <line x1="${pl}" x2="${W - pr}" y1="${y0}" y2="${y0}" style="stroke:var(--faint)"/>
      ${m.strikes.map(k => vline(k, 'var(--line2)', '1 3')).join('')}
      ${vline(s0, 'var(--muted)', '3 3')}${m.bes.map(b => vline(b, 'var(--warn)', '3 3')).join('')}
      <polyline points="${pts(ex)}" fill="none" style="stroke:var(--ink)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
      ${on ? `<polyline points="${pts(on)}" fill="none" style="stroke:var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>` : ''}
      <g id="scHov" style="display:none"><line id="scHl" y1="${pt}" y2="${H - pb}" style="stroke:var(--muted)"/>
        <circle id="scHe" r="4" style="fill:var(--ink);stroke:var(--panel);stroke-width:2"/>${on ? '<circle id="scHo" r="4" style="fill:var(--accent);stroke:var(--panel);stroke-width:2"/>' : ''}</g>
      <rect id="scHit" x="${pl}" y="${pt}" width="${W - pl - pr}" height="${H - pt - pb}" style="fill:transparent;cursor:crosshair"/>
    </svg><div class="sc-tip" id="scTip" hidden></div>`;
  const svg = $('scChart').querySelector('svg'), hov = $('scHov'), tip = $('scTip');
  const onWord = t === 0 ? 'Today' : `In ${t} day${t > 1 ? 's' : ''}`;
  $('scHit').onmousemove = e => {
    const rc = svg.getBoundingClientRect(), px = (e.clientX - rc.left) * W / rc.width, x = x0 + (px - pl) / (W - pl - pr) * (x1 - x0);
    const ve = scPL(L, x, T), vo = on ? scPL(L, x, t) : null;
    hov.style.display = '';
    $('scHl').setAttribute('x1', X(x)); $('scHl').setAttribute('x2', X(x));
    $('scHe').setAttribute('cx', X(x)); $('scHe').setAttribute('cy', Y(ve));
    if (on) { $('scHo').setAttribute('cx', X(x)); $('scHo').setAttribute('cy', Y(vo)); }
    const row = (lab, v, c) => `<div class="row"><span><i style="background:${c}"></i>${lab}</span><b class="num ${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${scSign(v)}</b></div>`;
    tip.innerHTML = `<div class="row"><span>${esc(SYM)} at</span><b class="num">${money(x)} <span class="faint">(${pctTxt(x / s0 - 1, 1)})</span></b></div>`
      + (on ? row(onWord, vo, 'var(--accent)') : '') + row(`At expiry, ${expDay}`, ve, 'var(--ink)');
    tip.hidden = false;
    const left = (e.clientX - rc.left) + 14, w = tip.offsetWidth;
    tip.style.left = (left + w > rc.width ? left - w - 28 : left) + 'px';
    tip.style.top = Math.max(0, (e.clientY - rc.top) - tip.offsetHeight / 2) + 'px';
  };
  $('scHit').onmouseleave = () => { hov.style.display = 'none'; tip.hidden = true; };
  $('scLegend').innerHTML = `<span style="color:var(--ink)">━</span> at expiry, ${expDay} &nbsp; ${on ? `<span style="color:var(--accent)">━</span> ${t === 0 ? 'today' : 'on ' + scDayWord(t)} &nbsp; ` : ''}
    <span style="color:var(--muted)">┆</span> price now ${money(s0)} &nbsp; ${m.bes.length ? `<span style="color:var(--warn)">┆</span> break-even &nbsp; ` : ''}<span style="color:var(--line2)">┆</span> strikes`;
  // profit or loss at a few prices
  const moves = m.sd < 0.04 ? [-0.1, -0.05, -0.025, 0, 0.025, 0.05, 0.1] : m.sd < 0.1 ? [-0.2, -0.1, -0.05, 0, 0.05, 0.1, 0.2] : [-0.4, -0.2, -0.1, 0, 0.1, 0.2, 0.4];
  const cell = v => `<td class="r num ${v > 0.005 ? 'up' : v < -0.005 ? 'down' : ''}">${scSign(Math.round(v * 100) / 100)}</td>`;
  $('scTable').innerHTML = `<div class="tw"><table class="t"><thead><tr><th>If ${esc(SYM)} is at</th>
      ${moves.map(mv => `<th class="r">${money(s0 * (1 + mv))}<div class="faint">${mv ? pctTxt(mv, 1) : 'unchanged'}</div></th>`).join('')}</tr></thead><tbody>
      ${on ? `<tr><td>${t === 0 ? 'Today' : 'On ' + scDayWord(t)}</td>${moves.map(mv => cell(scPL(L, s0 * (1 + mv), t))).join('')}</tr>` : ''}
      <tr><td>At expiry, ${expDay}</td>${moves.map(mv => cell(scPL(L, s0 * (1 + mv), T))).join('')}</tr></tbody></table></div>`;
}

$('scCard').addEventListener('change', e => {
  const el = e.target, legs = S.sc.legs;
  if (el.id === 'scStrat') { S.sc.strat = el.value; localStorageSet('scStrat', el.value); S.sc.legs = null; scLoad(S.sc.d && S.sc.d.exp); }
  else if (el.id === 'scExp') scLoad(el.value, true);
  else if (el.id === 'scFar') scLoad(S.sc.d.exp, true, el.value);
  else if (el.id === 'scQty') { S.sc.qty = Math.min(100, Math.max(1, Math.round(+el.value || 1))); scDraw(); }
  else if (el.classList.contains('sc-k') && legs) { const l = legs[+el.dataset.i]; l.k = +el.value; l.px = null; scDraw(); }
  else if (el.classList.contains('sc-px') && legs) { const v = parseFloat(el.value); legs[+el.dataset.i].px = v >= 0 ? v : null; scDraw(); }
});
$('scCard').addEventListener('click', e => {
  const b = e.target.closest('#scFill button');
  if (b && S.sc.legs) { S.sc.fill = b.dataset.f; S.sc.legs.forEach(l => { l.px = null; }); scDraw(); return; }
  if (e.target.closest('#scRef')) { S.sc.chains = {}; scLoad(S.sc.d && S.sc.d.exp, true, S.sc.far && S.sc.far.exp); }
});
$('scCard').addEventListener('input', e => { if (e.target.id === 'scDay') { S.sc.day = +e.target.value; scDrawChart(); } });
new IntersectionObserver((ents, ob) => { if (ents.some(x => x.isIntersecting)) { ob.disconnect(); if (!S.sc.started) scLoad(S.optd ? S.optd.exp : ''); } },
  {rootMargin: '300px'}).observe($('scCard'));
document.addEventListener('themechange', () => scDrawChart());

$('optNote').innerHTML = `<b>What our tests found about trading options</b> (our research log: options_research.py, options_survey.py,
  wcb_calls_30d.py, options_30d_signals.py):
  buying them lost more often than it won. QQQ weekly calls (Feb 2024 – Nov 2026) averaged +7.7% a trade, but the typical trade lost 65%; puts lost
  at every horizon. Calls 1–2 months out on rising US stocks averaged +26% to +41% a trade, yet about 44% lost 90% or more. Buying 30-day calls on the
  bounce signal made them worse (−6.8% a trade), and none of 7 timing rules for 30-day calls or puts passed (2001–2026). Selling covered calls earned
  less than the shares (Cboe BXM +6.2% a year vs +10.0%, 2002–2026). One contract is 100 shares. Prices here come from Alpaca's free indicative feed:
  check the live quote at your broker before ordering.`;

// ---------------------------------------------------------------- cheap or expensive? (2026-12-01)
async function loadIV(tries = 0) {
  try {
    const d = await api('/api/ivrank/' + encodeURIComponent(SYM));
    if (d.building && !d.hist) {
      $('ivBox').innerHTML = `<span class="faint">Building ${esc(SYM)}'s option price history from Alpaca's records since Feb 2024 (about 20 seconds)…</span>`;
      if (tries < 10) setTimeout(() => loadIV(tries + 1), 6000);
      return;
    }
    S.iv = d; drawIV();
  } catch (e) { $('ivBox').innerHTML = ''; }
}
function drawIV() {
  const d = S.iv; if (!d) return;
  const p0 = x => x == null ? '—' : (x * 100).toFixed(0) + '%';
  const cls = /expensive/.test(d.word || '') ? 'down' : /cheap/.test(d.word || '') ? 'up' : '';
  let txt;
  if (d.iv != null && d.pct != null) {
    txt = `${esc(SYM)} options are <b class="${cls}">${esc(d.word)}</b> right now. Implied volatility, the yearly swing the options price in, is
      <b>${p0(d.iv)}</b>: higher than ${p0(d.pct)} of the past year's weekly readings (range ${p0(d.lo)} – ${p0(d.hi)}, typical ${p0(d.median)}).`;
  } else if (d.iv != null) txt = `Implied volatility ${p0(d.iv)}; not enough history yet to compare.`;
  else txt = 'No implied volatility for this stock right now.';
  if (d.hv != null && d.iv != null) {
    txt += ` Over the last month ${esc(SYM)} actually moved at <b>${p0(d.hv)}</b> a year, so the options price
      ${d.ratio > 1.15 ? 'bigger' : d.ratio < 0.87 ? 'smaller' : 'about the same'} swings than it has been making.`;
  }
  $('ivBox').innerHTML = `<h3 class="sub-h" style="margin-top:0">Cheap or expensive?</h3><div>${txt}</div>${ivChart(d)}
    <div class="note">Weekly since ${d.hist && d.hist.length ? dayYear(d.hist[0].d) : '—'}: the at-the-money call and put about 30 days out,
      implied volatility from their closing prices (rebuilt from Alpaca's historical option prices${d.building ? '; updating now' : ''}).
      Expensive options need a bigger move to pay off; cheap ones aren't a buy signal by themselves (not tested here).</div>`;
}
function ivChart(d) {
  const h = d.hist || []; if (h.length < 5) return '';
  const W = Math.round(Math.max(420, Math.min(1500, ($('optCard').clientWidth || 800) - 56))), H = 140, pl = 42, pr = 12, pt = 8, pb = 20;
  const vals = h.map(x => x.iv).concat(d.iv != null ? [d.iv] : []);
  const lo = Math.min(...vals) * 0.95, hi = Math.max(...vals) * 1.05;
  const t0 = Date.parse(h[0].d), t1 = Date.now();
  const X = s => pl + (Date.parse(s) - t0) / (t1 - t0) * (W - pl - pr), Y = v => pt + (hi - v) / (hi - lo) * (H - pt - pb);
  const yearAgo = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  const band = d.lo != null && d.hi != null ? `<rect x="${X(yearAgo).toFixed(1)}" y="${Y(d.hi).toFixed(1)}" width="${(W - pr - X(yearAgo)).toFixed(1)}"
    height="${(Y(d.lo) - Y(d.hi)).toFixed(1)}" style="fill:var(--accentbg)"/>` : '';
  const years = [...new Set(h.map(x => x.d.slice(0, 4)))].map(y => y + '-01-01').filter(s => Date.parse(s) > t0);
  const today = new Date().toISOString().slice(0, 10);
  return `<svg class="ivchart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Implied volatility history">${band}
    ${[lo, (lo + hi) / 2, hi].map(v => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" style="stroke:var(--line)"/>
      <text x="${pl - 6}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end" style="fill:var(--muted);font-size:10px">${(v * 100).toFixed(0)}%</text>`).join('')}
    ${years.map(s => `<text x="${X(s).toFixed(1)}" y="${H - 5}" text-anchor="middle" style="fill:var(--muted);font-size:10px">${s.slice(0, 4)}</text>`).join('')}
    <polyline points="${h.map(x => `${X(x.d).toFixed(1)},${Y(x.iv).toFixed(1)}`).join(' ')}" fill="none" style="stroke:var(--ink)" stroke-width="1.5"/>
    ${d.iv != null ? `<circle cx="${X(today).toFixed(1)}" cy="${Y(d.iv).toFixed(1)}" r="4.5" style="fill:var(--accent)"/>` : ''}</svg>
    <div class="note"><span style="color:var(--ink)">━</span> weekly implied volatility &nbsp; <span style="color:var(--accent)">●</span> today
      ${d.iv != null ? (d.iv * 100).toFixed(0) + '%' : ''} &nbsp; <span class="ivband"></span> the past year's range</div>`;
}
async function loadUoaFor() {
  try {
    const d = await api('/api/unusual');
    const rows = (d.rows || []).filter(r => r.sym === SYM);
    if (!rows.length) { $('uoaBox').hidden = true; return; }
    $('uoaBox').hidden = false;
    $('uoaBox').innerHTML = `<h3 class="sub-h" style="margin-top:0">${tipSpan(`Unusual activity in ${SYM} options`, TIPS['Unusual options activity'])}</h3>
      <div class="tw"><table class="t"><thead><tr>${[['Contract'], ['Days left', 'r'], ['Volume', 'r'], ['Open interest', 'r'], ['× open int.', 'r'],
        ['Premium', 'r'], ['Strike vs price', 'r'], ['IV', 'r']].map(([l, c]) => tipTh(l, c)).join('')}</tr></thead><tbody>
      ${rows.map(r => `<tr><td><span class="chg ${r.cp === 'C' ? 'up' : 'down'}">${esc(expLabel(r.exp, r.k, r.cp))}</span></td>
        <td class="r num">${r.dte}</td><td class="r num">${r.vol.toLocaleString()}</td><td class="r num">${r.oi.toLocaleString()}</td>
        <td class="r num">${r.ratio.toFixed(1)}×</td><td class="r num">${kmb(r.premium)}</td><td class="r">${moneyness(r)}</td>
        <td class="r num">${r.iv == null ? '—' : (r.iv * 100).toFixed(0) + '%'}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="note">From the latest market scan${d.asof ? ' (' + when(d.asof) + ' ET)' : ''}: volume at least twice the open interest, $500K+ premium,
        7+ days to expiry. Not a tested signal; it can't tell buys from sells.</div>`;
  } catch (e) { $('uoaBox').hidden = true; }
}

new IntersectionObserver((ents, ob) => { if (ents.some(x => x.isIntersecting)) { ob.disconnect(); loadOptions(); loadIV(); loadUoaFor(); } },
  {rootMargin: '300px'}).observe($('optCard'));

loadInfo();
loadNews();
loadTerm();
loadAbout();
loadAnalysts();
loadChart();
loadSignal();
loadInsider();
loadReact();
loadHolders();
loadFund();
loadDetails();
pollQuote();
loadWl();
