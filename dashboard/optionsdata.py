"""Options data for the dashboard, added 2026-12-01 when the user asked for:
1. Unusual options activity: contracts trading far more than their open interest today (the usual measure; it does
   not show whether a trade was a buy or a sell, and hedges and spreads look the same as bets).
2. "Is the option cheap or expensive?": today's implied volatility against its own history. Alpaca's free plan keeps
   option prices back to February 2024, including expired contracts, so the history is rebuilt rather than waited for:
   every week, the at-the-money call and put of the monthly expiry about 30 days out, implied volatility solved from
   their closing prices.
Neither is a tested buy/sell signal; the pages say so.
"""

from __future__ import annotations

import math
from datetime import date, datetime, timedelta, timezone
from typing import Callable

DATA = "https://data.alpaca.markets"
TRADE = "https://paper-api.alpaca.markets/v2"
RATE = 0.04
HISTORY_START = date(2024, 2, 2)


# ----------------------------------------------------------------------------- pricing helpers
def _ncdf(x: float) -> float:
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def bs(cp: str, s: float, k: float, t: float, v: float, r: float = RATE) -> float:
    if t <= 0 or v <= 0:
        return max(s - k, 0.0) if cp == "C" else max(k - s, 0.0)
    d1 = (math.log(s / k) + (r + v * v / 2) * t) / (v * math.sqrt(t))
    d2 = d1 - v * math.sqrt(t)
    return s * _ncdf(d1) - k * math.exp(-r * t) * _ncdf(d2) if cp == "C" else k * math.exp(-r * t) * _ncdf(-d2) - s * _ncdf(-d1)


def implied_vol(cp: str, price: float, s: float, k: float, t: float) -> float | None:
    """Bisection on Black-Scholes; None when the price is below what the option is worth today or the result is silly."""
    intrinsic = max(s - k, 0.0) if cp == "C" else max(k - s, 0.0)
    if not price or price <= intrinsic + 1e-6 or t <= 0:
        return None
    lo, hi = 0.01, 5.0
    for _ in range(80):
        mid = (lo + hi) / 2
        if bs(cp, s, k, t, mid) > price:
            hi = mid
        else:
            lo = mid
    v = (lo + hi) / 2
    return v if 0.03 < v < 4.5 else None


def occ(root: str, exp: date, cp: str, k: float) -> str:
    return f"{root}{exp:%y%m%d}{cp}{int(round(k * 1000)):08d}"


# ----------------------------------------------------------------------------- 2. implied volatility history
def monthly_strikes(sym: str, year: int, month: int, get: Callable) -> tuple[str, list[float]] | None:
    """The monthly expiry of that month (the Friday in the 15th-21st window, or the day with the most strikes) and its
    call strikes. Past months never change, so the caller can keep them on disk."""
    start, end = date(year, month, 15), date(year, month, 21)
    found: dict[str, set] = {}
    today = date.today()                                      # expired months: inactive only; future: active only
    statuses = ["inactive"] if end < today else ["active"] if start > today else ["active", "inactive"]
    for status in statuses:
        token = None
        for _ in range(4):
            q = {"underlying_symbols": sym, "expiration_date_gte": start.isoformat(), "expiration_date_lte": end.isoformat(),
                 "type": "call", "status": status, "limit": 1000}
            if token:
                q["page_token"] = token
            js = get(f"{TRADE}/options/contracts", q) or {}
            for c in js.get("option_contracts", []):
                found.setdefault(c["expiration_date"], set()).add(float(c["strike_price"]))
            token = js.get("next_page_token")
            if not token:
                break
    if not found:
        return None
    fridays = [e for e in found if date.fromisoformat(e).weekday() == 4]
    exp = max(fridays or found, key=lambda e: len(found[e]))
    return exp, sorted(found[exp])


def iv_history(sym: str, raw_closes: dict, get: Callable, strikes_of: Callable) -> list[dict]:
    """Weekly at-the-money ~30-day implied volatility since February 2024.
    raw_closes: date -> close in the prices of the day (not split-adjusted), to match the strikes of the time.
    strikes_of(year, month) -> (expiry, strikes) or None (cached by the caller)."""
    days = sorted(raw_closes)
    if not days:
        return []
    weeks: dict[tuple, date] = {}
    for d in days:
        if d >= HISTORY_START:
            weeks[d.isocalendar()[:2]] = d                    # the last trading day of each week
    samples = []
    today = date.today()
    for d in sorted(weeks.values()):
        best = None
        for dm in range(0, 3):                                # this month's and the next two monthly expiries
            y, m = d.year + (d.month - 1 + dm) // 12, (d.month - 1 + dm) % 12 + 1
            got = strikes_of(y, m)
            if not got:
                continue
            exp, strikes = date.fromisoformat(got[0]), got[1]
            gap = (exp - d).days
            if 18 <= gap <= 52 and (best is None or abs(gap - 30) < abs(best[1] - 30)):
                best = (exp, gap, strikes)
        if not best or not best[2]:
            continue
        s = raw_closes[d]
        k = min(best[2], key=lambda x: abs(x - s))
        if abs(k / s - 1) > 0.05:                             # no strike near the money that month
            continue
        samples.append({"d": d, "exp": best[0], "k": k, "s": s,
                        "c": occ(sym.replace(".", ""), best[0], "C", k), "p": occ(sym.replace(".", ""), best[0], "P", k)})
    if not samples:
        return []
    closes: dict[str, dict] = {}
    for i in range(0, len(samples), 40):                      # 80 contracts a request, over that batch's dates
        batch = samples[i:i + 40]
        syms = sorted({x["c"] for x in batch} | {x["p"] for x in batch})
        token = None
        for _ in range(6):
            # an end inside the last 15 minutes asks for real-time OPRA data, which the free plan refuses (403)
            end = min(datetime.combine(batch[-1]["d"] + timedelta(days=1), datetime.min.time(), tzinfo=timezone.utc),
                      datetime.now(timezone.utc) - timedelta(minutes=20))
            q = {"symbols": ",".join(syms), "timeframe": "1Day", "start": (batch[0]["d"] - timedelta(days=1)).isoformat() + "T00:00:00Z",
                 "end": end.strftime("%Y-%m-%dT%H:%M:%SZ"), "limit": 10000}
            if token:
                q["page_token"] = token
            js = get(f"{DATA}/v1beta1/options/bars", q) or {}
            for s, rows in (js.get("bars") or {}).items():
                for r in rows:
                    closes.setdefault(s, {})[r["t"][:10]] = (r.get("c"), r.get("v") or 0)
            token = js.get("next_page_token")
            if not token:
                break
    out = []
    for x in samples:
        t = (x["exp"] - x["d"]).days / 365
        ivs = []
        for cp in ("c", "p"):
            c, v = closes.get(x[cp], {}).get(x["d"].isoformat(), (None, 0))
            if c and v:
                iv = implied_vol(cp.upper(), c, x["s"], x["k"], t)
                if iv:
                    ivs.append(iv)
        if ivs:
            out.append({"d": x["d"].isoformat(), "iv": sum(ivs) / len(ivs), "exp": x["exp"].isoformat(), "k": x["k"]})
    return out


def iv_verdict(hist: list[dict], iv_now: float | None, hv: float | None) -> dict:
    """Where today's implied volatility sits in the past year, in plain words."""
    one = [h["iv"] for h in hist if date.fromisoformat(h["d"]) >= date.today() - timedelta(days=365)]
    out = {"iv": iv_now, "hv": hv, "n": len(one)}
    if iv_now and len(one) >= 20:
        lo, hi = min(one), max(one)
        out.update(lo=lo, hi=hi, rank=(iv_now - lo) / (hi - lo) if hi > lo else None,
                   pct=sum(1 for v in one if v < iv_now) / len(one), median=sorted(one)[len(one) // 2])
        p = out["pct"]
        out["word"] = ("expensive" if p >= 0.8 else "on the expensive side" if p >= 0.6 else "cheap" if p <= 0.2
                       else "on the cheap side" if p <= 0.4 else "about normal")
    if iv_now and hv:
        out["ratio"] = iv_now / hv
    return out


# ----------------------------------------------------------------------------- 1. unusual options activity
INDEX_FUNDS = {"SPY", "QQQ", "IWM", "DIA"}


def scan_unusual(sym: str, spot: float, get: Callable, oi_of: Callable, min_premium: float | None = None,
                 min_ratio: float = 2.0, min_volume: int = 1000, min_dte: int = 7, per_name: int = 10,
                 max_itm: float = 0.05) -> list[dict]:
    """Contracts in one stock whose volume today is at least `min_ratio` times their open interest, with real money
    behind them ($500K+ premium; $2M+ for the index funds). Contracts expiring within `min_dte` days are left out: same-day
    and next-day options always trade many times their open interest (SPY's 0-day calls: 443,804 traded vs 625 open
    on 2026-12-01). Index funds: strikes within 6%, 45 days; stocks: 25%, 60 days."""
    idx = sym in INDEX_FUNDS
    band, horizon = (0.06, 45) if idx else (0.25, 60)
    if min_premium is None:
        min_premium = 2_000_000 if idx else 500_000
    today = date.today()
    lo, hi = round(spot * (1 - band), 2), round(spot * (1 + band), 2)
    snaps, token = {}, None
    for _ in range(8):
        q = {"expiration_date_gte": (today + timedelta(days=min_dte)).isoformat(),
             "expiration_date_lte": (today + timedelta(days=horizon)).isoformat(), "strike_price_gte": lo,
             "strike_price_lte": hi, "limit": 1000}
        if token:
            q["page_token"] = token
        js = get(f"{DATA}/v1beta1/options/snapshots/{sym}", q) or {}
        snaps.update(js.get("snapshots") or {})
        token = js.get("next_page_token")
        if not token:
            break
    # only the latest session's volume: a contract's "daily bar" is from the last day it traded (an AAPL call last traded
    # Nov 30 showed up as today's volume on Dec 1)
    days = [(sn.get("dailyBar") or {}).get("t", "")[:10] for sn in snaps.values()]
    session = max((d for d in days if d), default="")
    busy = {s: sn for s, sn in snaps.items() if ((sn.get("dailyBar") or {}).get("v") or 0) >= min_volume
            and (sn.get("dailyBar") or {}).get("t", "")[:10] == session}
    if not busy:
        return []
    oi = oi_of(sym, lo, hi, horizon)                          # contract -> open interest (yesterday's report)
    out = []
    for s, sn in busy.items():
        bar = sn.get("dailyBar") or {}
        v, vw = int(bar.get("v") or 0), float(bar.get("vw") or bar.get("c") or 0)
        o = oi.get(s)
        if o is None or v < min_ratio * max(o, 1):
            continue
        prem = v * vw * 100
        if prem < min_premium:
            continue
        k, cp = int(s[-8:]) / 1000, s[-9]
        otm = (k / spot - 1) if cp == "C" else (1 - k / spot)
        if otm < -max_itm:          # deep in the money: mostly dividend and arbitrage trades (XOM's $130 calls, 2026-12-01)
            continue
        exp = date(2000 + int(s[-15:-13]), int(s[-13:-11]), int(s[-11:-9]))
        g = sn.get("greeks") or {}
        out.append({"sym": sym, "contract": s, "exp": exp.isoformat(), "dte": (exp - today).days, "k": k, "cp": cp,
                    "vol": v, "oi": o, "ratio": v / max(o, 1), "premium": prem, "avg_price": vw,
                    "iv": sn.get("impliedVolatility"), "delta": g.get("delta"), "spot": spot,
                    "otm": otm, "day": (bar.get("t") or "")[:10],
                    "last_trade": ((sn.get("latestTrade") or {}).get("t") or "")[:19]})
    out.sort(key=lambda r: -r["premium"])
    return out[:per_name]
