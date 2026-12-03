// Coin page (2026-12-03): Bitcoin, Ether or Solana. Live price, chart, order book, key numbers and headlines.
// The live price, the order book and the charts up to a month come from Alpaca's crypto data (free, real time, around
// the clock); the longer charts, the 52-week range and the all-time high from Yahoo Finance's daily history (the whole
// market); headlines from Yahoo Finance. For watching: there is no buy/sell signal here.
const $ = id => document.getElementById(id);
const ASKED = decodeURIComponent(location.pathname.split('/').filter(Boolean).pop() || '').toUpperCase();
const KEY = Object.keys(COINS).find(k => k === ASKED || COINS[k][0] === ASKED) || null;
const SHORT = KEY ? COINS[KEY][0] : ASKED;
const RANGES = [['1D', '24 hours'], ['5D', '5 days'], ['1M', '1 month'], ['6M', '6 months'], ['1Y', '1 year'], ['5Y', '5 years']];
const RANGE_WORD = Object.fromEntries(RANGES);
const BAR_WORD = {'1D': '5-minute bars', '5D': '30-minute bars', '1M': 'hourly bars', '6M': 'daily bars', '1Y': 'daily bars', '5Y': 'weekly bars'};
const BAR_SEC = {'1D': 300, '5D': 1800, '1M': 3600};      // intraday bar lengths, for the live last bar
const S = {range: RANGES.some(r => r[0] === localStorageGet('crange')) ? localStorageGet('crange') : '1Y', tone: 'all'};
document.title = (KEY ? `${COINS[KEY][1]} (${SHORT})` : ASKED) + ' · Stock Analysis Dashboard';
const homeHref = () => `/?mode=crypto&days=${getDays()}`;
$('home').href = homeHref();
LQ.fast = true;                                             // coins trade around the clock: live prices every 2 s

timeframe($('tf'), () => { $('home').href = homeHref(); loadInfo(); loadNews(); });
$('theme').onclick = toggleTheme;
searchBox($('q'), $('qs'), sym => location.href = stockHref(sym));
$('coins').innerHTML = Object.entries(COINS).map(([k, c]) => `<button data-k="${k}" class="${k === KEY ? 'on' : ''}" title="${esc(c[1])}">${esc(c[0])}</button>`).join('');
$('coins').onclick = e => { const b = e.target.closest('button'); if (b && b.dataset.k !== KEY) location.href = stockHref(b.dataset.k); };
$('rng').innerHTML = RANGES.map(([r, t]) => `<button data-r="${r}" title="${t}" class="${r === S.range ? 'on' : ''}">${r}</button>`).join('');
$('rng').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  S.range = b.dataset.r; localStorageSet('crange', S.range);
  $('rng').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  loadChart();
};

const amt = x => x == null ? '—' : x >= 1000 ? Math.round(x).toLocaleString('en-US') : x >= 100 ? x.toFixed(1) : x >= 1 ? x.toFixed(3) : x.toFixed(5);
const posIn = (p, lo, hi) => hi > lo && p != null ? Math.max(0, Math.min(100, (p - lo) / (hi - lo) * 100)) : 50;
const dayYear = iso => iso ? new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', {timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric'}) : '—';
const etSec = iso => iso ? new Date(iso).toLocaleTimeString('en-US', {timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', second: '2-digit'}) : '';

// ---------------------------------------------------------------- chart
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const fade = (c, a) => {                                    // a theme colour, see-through
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) { const n = parseInt(m[1], 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }
  return c;
};
const isIntra = () => S.range in BAR_SEC;
let chart, candles, volume, chartSeq = 0;
const chartOpts = () => ({
  autoSize: true,
  layout: {background: {type: 'solid', color: css('--panel')}, textColor: css('--faint'), fontFamily: css('--mono'), fontSize: 11},
  grid: {vertLines: {visible: false}, horzLines: {color: css('--rule')}},
  rightPriceScale: {borderColor: css('--line'), minimumWidth: 78},
  timeScale: {borderColor: css('--line'), timeVisible: isIntra(), secondsVisible: false},
  crosshair: {mode: LightweightCharts.CrosshairMode.Normal,
    vertLine: {color: css('--line2'), labelBackgroundColor: css('--line2')}, horzLine: {color: css('--line2'), labelBackgroundColor: css('--line2')}},
});
function makeChart() {
  const el = $('chart'); el.innerHTML = '';
  chart = LightweightCharts.createChart(el, chartOpts());
  candles = chart.addCandlestickSeries({upColor: css('--up-c'), downColor: css('--down-c'), borderVisible: false,
    wickUpColor: css('--up-c'), wickDownColor: css('--down-c'), priceLineStyle: LightweightCharts.LineStyle.Dotted});
  volume = chart.addHistogramSeries({priceFormat: {type: 'volume'}, priceScaleId: '', lastValueVisible: false, priceLineVisible: false});
  volume.priceScale().applyOptions({scaleMargins: {top: 0.82, bottom: 0}});
}
function dropChart() {
  if (chart) { try { chart.remove(); } catch (e) {} }
  chart = null;
}
const candleOf = r => ({time: r.time, open: r.open, high: r.high, low: r.low, close: r.close});
const volOf = r => ({time: r.time, value: r.volume, color: fade(r.close >= r.open ? css('--up-c') : css('--down-c'), 0.4)});

async function loadChart() {
  const seq = ++chartSeq, r = S.range;
  $('chartSub').textContent = `${RANGE_WORD[r]} · ${BAR_WORD[r]}`;
  let rows;
  try { const d = await api(`/api/crypto/bars/${KEY}?range=${r}`); rows = d.bars; S.src = d.src; }
  catch (e) {
    if (seq !== chartSeq) return;
    dropChart(); $('chart').innerHTML = `<div class="empty err">Couldn't load prices: ${esc(e.message)}</div>`; return;
  }
  if (seq !== chartSeq) return;                            // a newer choice is already loading
  if (!chart) makeChart();
  S.rows = rows.map(x => Object.assign({}, x));            // copies: the live price updates the last one
  candles.setData(S.rows.map(candleOf));
  volume.setData(S.rows.map(volOf));
  chart.applyOptions({timeScale: {timeVisible: isIntra()}});
  chart.timeScale().fitContent();
  drawLegend();
}
function drawLegend() {
  $('legend').innerHTML = [isIntra() ? 'times are New York time' : 'each bar runs midnight to midnight UTC' + (S.range === '5Y' ? ', a week at a time' : ''),
    S.src === 'yahoo' ? 'volume: dollars traded across the market (Yahoo Finance)' : "volume: dollars traded on Alpaca's venue",
    lqLive() ? 'last price live' : ''].filter(Boolean).join(' &nbsp;·&nbsp; ');
}
window.addEventListener('themechange', () => { dropChart(); loadChart(); });

// The live price moves the chart's last bar, or starts the next one.
const nyParts = new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'});
function nyWall(dt) {                                       // New York wall-clock time as seconds, like the chart's bars
  const p = Object.fromEntries(nyParts.formatToParts(dt).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) / 1000;
}
function liveCandle(q) {
  if (!q || !q.t || !chart || !S.rows || !S.rows.length || S.range === '5Y') return;
  let t;
  if (isIntra()) { const s = nyWall(new Date(q.t)); t = s - s % BAR_SEC[S.range]; }
  else t = new Date(q.t).toISOString().slice(0, 10);       // daily bars are UTC days
  let last = S.rows[S.rows.length - 1];
  if (t < last.time) return;
  if (t === last.time) Object.assign(last, {high: Math.max(last.high, q.p), low: Math.min(last.low, q.p), close: q.p});
  else {
    last = {time: t, open: last.close, high: Math.max(last.close, q.p), low: Math.min(last.close, q.p), close: q.p, volume: 0};
    S.rows.push(last);
  }
  candles.update(candleOf(last));
}

// ---------------------------------------------------------------- order book
// The best bids and asks on Alpaca's crypto venue, refreshed every 3 seconds. Bars show the size waiting up to each price.
async function loadBook() {
  try { S.book = await api(`/api/crypto/book/${KEY}`); drawBook(); }
  catch (e) { if (!S.book) $('book').innerHTML = `<div class="empty err">Couldn't load the order book: ${esc(e.message)}</div>`; }
}
function drawBook() {
  const b = S.book; if (!b) return;
  const N = 12, asks = b.asks.slice(0, N), bids = b.bids.slice(0, N);
  if (!asks.length && !bids.length) { $('book').innerHTML = '<div class="empty">The order book is empty right now.</div>'; return; }
  const ref = b.mid || (asks[0] || bids[0])[0], dec = ref >= 1000 ? 2 : ref >= 10 ? 3 : 4;   // enough to tell levels apart
  const px = p => '$' + p.toLocaleString('en-US', {minimumFractionDigits: dec, maximumFractionDigits: dec});
  let ca = 0, cb = 0;
  const A = asks.map(([p, s]) => ({p, s, c: ca += s})), B = bids.map(([p, s]) => ({p, s, c: cb += s}));
  const max = Math.max(ca, cb) || 1;
  const row = (r, side) => `<div class="ob-r ${side}" style="--w:${(r.c / max * 100).toFixed(1)}%"><span class="${side === 'a' ? 'down' : 'up'}">${px(r.p)}</span><span>${amt(r.s)}</span><span>${kmb(r.p * r.s)}</span></div>`;
  const pct = b.spread != null && b.mid ? b.spread / b.mid * 100 : null;
  $('book').innerHTML = `<div class="ob"><div class="ob-h"><span>Price</span><span>Size (${esc(SHORT)})</span><span>Value</span></div>
    ${A.slice().reverse().map(r => row(r, 'a')).join('')}
    <div class="ob-mid"><span>Spread ${b.spread != null ? px(b.spread) : '—'}${pct != null ? ` (${pct.toFixed(pct < 0.01 ? 4 : 3)}%)` : ''}</span><span>Mid ${b.mid != null ? px(b.mid) : '—'}</span></div>
    ${B.map(r => row(r, 'b')).join('')}</div>`;
  $('bookSub').textContent = `Best ${N} each side · ${b.t ? etSec(b.t) + ' ET' : ''}`;
}

// ---------------------------------------------------------------- price and key numbers
let infoSeq = 0;
async function loadInfo(quiet) {
  const seq = ++infoSeq, days = getDays();
  if (!quiet && S.info && S.info.days !== days) {
    document.body.classList.add('busy');
    $('busy').textContent = `Loading ${TF_WORDS[days]}…`;
  }
  let d;
  try { d = await api(`/api/crypto/coin/${KEY}?days=${days}`); }
  catch (e) { if (seq === infoSeq && !quiet) $('status').innerHTML = `<span class="err">${esc(e.message)}</span>`; return; }
  finally { if (seq === infoSeq) document.body.classList.remove('busy'); }
  if (seq !== infoSeq) return;
  S.info = d; drawInfo();
}
function drawInfo() {
  const d = S.info, w = TF_WORDS[d.days];
  $('sym').textContent = SHORT; $('name').textContent = `${d.name} · ${SHORT}/USD`;
  $('px').textContent = money(d.price); $('px').dataset.lp = KEY; delete $('px').dataset.px;
  const ref = d.chg != null && d.price ? d.price / (1 + d.chg) : '';
  $('pxchg').innerHTML = `<span data-lc="${KEY}" data-nd="2">${chg(d.chg24h, 2)}</span> <span class="muted">24 hours</span>`
    + (d.days > 1 ? ` &nbsp;<span data-lw="${KEY}" data-ref="${ref}" data-nd="2">${chg(d.chg, 2)}</span> <span class="muted">over ${w}</span>` : '')
    + '<span class="livebadge" id="pxlive"></span>';
  topQuote(KEY, d.price, `<span data-lc="${KEY}" data-nd="2">${chg(d.chg24h, 2)}</span><span class="tq-w">24h</span>`);
  setWatch(d.watched);
  const k = (l, v, t, extra = '') => `<div class="kpi"><div class="l">${tipSpan(l, t)}</div><div class="v">${v}</div>${extra}</div>`;
  const bar = (lo, hi) => `<div class="rangebar"><i style="left:${posIn(d.price, lo, hi).toFixed(1)}%"></i></div>`;
  const span = (lo, hi) => `<span class="num" style="font-size:13px">${money(lo)} – ${money(hi)}</span>`;
  const off = d.ath && d.price ? 1 - d.price / d.ath : null, yh = d.hist === 'yahoo';
  $('kpis').innerHTML = [
    k('24-hour range', span(d.lo24, d.hi24), "The lowest and highest trades of the last 24 hours on Alpaca's venue; the dot shows where the price is now.", bar(d.lo24, d.hi24)),
    k('Change · ' + w, `<span data-lw="${KEY}" data-ref="${ref}">${chg(d.chg)}</span>`, 'The price change over the window chosen at the top, in calendar days: coins trade every day.'),
    d.days > 1 ? k('Range · ' + w, span(d.lo, d.hi), 'The lowest and highest prices over the window chosen at the top.', bar(d.lo, d.hi)) : '',
    k('52-week range', span(d.lo52, d.hi52), `The lowest price of the last 52 weeks (${dayYear(d.lo52_date)}) and the highest (${dayYear(d.hi52_date)}), `
      + (yh ? 'from daily prices across the market (Yahoo Finance).' : "from Alpaca's daily bars."), bar(d.lo52, d.hi52)),
    k(yh ? 'All-time high' : 'Highest since 2021', money(d.ath), yh ? `The highest price in Yahoo Finance's daily history, which starts on ${dayYear(d.data_from)}.`
      : `The highest price in Alpaca's crypto data, which starts on ${dayYear(d.data_from)}.`,
      `<div class="rng">${dayYear(d.ath_date)}${off != null ? (off > 0.0005 ? ` · now ${(off * 100).toFixed(0)}% below` : ' · at the high now') : ''}</div>`),
    d.mvol24 ? k('24-hour volume', kmb(d.mvol24), `The dollar value of ${esc(d.name)} traded across the market over the last 24 hours, as Yahoo Finance reports it. `
        + `Alpaca's own venue, whose prices this page shows, traded ${amt(d.vol24)} ${esc(SHORT)} (${kmb(d.dvol24)}).`,
        `<div class="rng">Alpaca's venue: ${kmb(d.dvol24)}</div>`)
      : k('24-hour volume', `${amt(d.vol24)} ${esc(SHORT)}`, "Coins traded on Alpaca's own venue over the last 24 hours, and their dollar value. The whole crypto market trades far more: this is the venue whose prices this page shows.",
        `<div class="rng">${kmb(d.dvol24)}</div>`),
  ].join('');
  drawNote(yh);
  lqApply();
}

function setWatch(on) {
  const b = $('watch'); b.dataset.on = on ? '1' : '';
  b.textContent = on ? '★ On your watchlist' : '☆ Add to watchlist';
  b.classList.toggle('primary', !on);
}
$('watch').onclick = async () => {
  const on = $('watch').dataset.on === '1';
  try {
    await api('/api/watchlist/' + KEY, {method: on ? 'DELETE' : 'POST'});
    setWatch(!on); toast(`${SHORT} ${on ? 'removed from' : 'added to'} your watchlist`);
  } catch (e) { toast(e.message, 4000); }
};

LQ.listeners.push(r => {
  const q = r.q[KEY]; if (!q) return;
  liveCandle(q);
  const fresh = q.t && Date.now() - Date.parse(q.t) < 120e3;
  const b = $('pxlive');
  if (b) { b.textContent = fresh ? 'Live' : 'As of ' + hmNY(q.t); b.className = 'livebadge' + (fresh ? '' : ' off'); topBadge(b); }
  if (!document.body.classList.contains('busy'))
    $('status').textContent = `Crypto trades around the clock · ${SRC_WORD.crypto} · ${etSec(q.t)} ET`;
  if (S.rows && !/live/.test($('legend').textContent)) drawLegend();
});

// ---------------------------------------------------------------- headlines
S.news = null;
let newsSeq = 0;
async function loadNews() {
  const seq = ++newsSeq;
  try {
    const d = await api(`/api/crypto/news/${KEY}?days=${getDays()}`);
    if (seq === newsSeq) { S.news = d; drawNews(); }
  } catch (e) { $('news').innerHTML = `<div class="empty err">Couldn't load headlines: ${esc(e.message)}</div>`; }
}
function toneButtons() {
  const it = (S.news && S.news.items) || [], np = it.filter(n => n.tone > 0).length, nn = it.filter(n => n.tone < 0).length;
  $('toneF').innerHTML = [['all', 'Any tone', ''], ['p', '● Positive', np], ['n', '● Negative', nn]].map(([k, l, c]) =>
    `<button class="fchip ${k === S.tone ? 'on' : ''}" data-k="${k}"><span class="${k === 'p' ? 'up' : k === 'n' ? 'down' : ''}">${l}</span>${c !== '' ? ` <span class="faint">${c}</span>` : ''}</button>`).join('');
}
$('toneF').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.tone = b.dataset.k; drawNews(); };
function drawNews() {
  const d = S.news; if (!d) return;
  toneButtons();
  $('newsSub').textContent = `${d.total} headlines over ${TF_WORDS[d.days]} · Yahoo Finance`
    + (d.days > 1 && d.oldest ? ` (its latest stories only: back to ${when(d.oldest)})` : '');
  const items = d.items.filter(n => S.tone === 'all' || (S.tone === 'p' ? n.tone > 0 : n.tone < 0));
  $('news').innerHTML = items.map(n => `<div class="feed-item"><div class="time">${when(n.time)}<div class="src">${esc(n.source || n.via)}</div></div>
    <div><div class="h"><a href="${esc(n.url)}" target="_blank" rel="noopener">${n.video ? '▶ ' : ''}${esc(n.headline)}</a></div>
    <div class="meta">${n.tag && n.tag !== 'Other' ? `<span class="tag">${esc(n.tag)}</span>` : ''}${(n.symbols || []).filter(s => s !== KEY).slice(0, 5).map(symChip).join('')}</div></div></div>`).join('')
    || '<div class="empty">No headlines in this window.</div>';
}

// ---------------------------------------------------------------- about the data
function drawNote(yh) {
  $('dataNote').innerHTML = `<div><b>Where the numbers come from.</b> The live price, the order book and the charts up to a month
  come from Alpaca's crypto data: free, real time and around the clock. Alpaca runs its own trading venue: its prices follow
  the wider market, but it handles a small share of all crypto trading, so the order book and its volume show this venue only.
  The price at the top is the midpoint of the best bid and ask, which updates every second: the venue trades only now and
  then, so its last trade can be minutes old.
  ${yh ? `The 6-month to 5-year charts, the windows of 30 days and more, the 52-week range and the all-time high come from
  Yahoo Finance's daily history, which covers the whole market. Alpaca's own daily highs and lows are sometimes far off
  (Solana's high on Nov 23, 2026 was 14.9% above the market's), so the shorter charts' highs and lows are also held to each
  finished day's market-wide range.`
  : `Yahoo Finance's daily history couldn't be loaded just now, so the longer charts use Alpaca's daily bars from January 2021${KEY === 'SOLUSD'
    ? ", which have no Solana trades from July 2023 to August 2024" : ''}; their highs and lows can be far off the market's.`}
  Daily bars run midnight to midnight UTC; shorter bars are shown in New York time. Headlines come from Yahoo Finance.</div>
  <div style="margin-top:8px"><b>No buy/sell signal.</b> Tests run for this dashboard in November 2026 found that hourly trading rules
  and buying dips in Bitcoin, Ether and Solana lost money after trading costs, and that slower daily trend rules mainly reduced the
  deep drops. Spot Bitcoin fund pages (such as IBIT) show the Bitcoin 50-day rule.</div>`;
}

// ---------------------------------------------------------------- start
function notCoin() {                                        // a coin this dashboard doesn't follow
  document.body.classList.add('unlisted');
  $('sym').textContent = ASKED || '—';
  $('status').textContent = 'Not a coin this dashboard follows';
  $('idxNote').innerHTML = `The dashboard follows three coins: ${Object.values(COINS).map(c => `<a href="/crypto/${c[0]}">${c[1]} (${c[0]})</a>`).join(', ')}.
    Search for a stock above, or go back to the <a href="/?mode=crypto">main page</a>.`;
  $('idxNote').hidden = false;
}
if (!KEY) notCoin();
else {
  loadInfo(); loadChart(); loadBook(); loadNews();
  lqSet([KEY], []); lqPoll();
  setInterval(() => { if (!document.hidden) loadBook(); }, 3000);
  setInterval(() => { if (!document.hidden) loadInfo(true); }, 2 * 60e3);
  setInterval(() => { if (!document.hidden) loadNews(); }, 5 * 60e3);
}
