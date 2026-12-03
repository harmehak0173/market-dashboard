"""Headline classifier and lean score shared by the dashboard (server.py) and the backtest
(scripts/lean_backtest.py), so both score stocks with the same code.

Lean score (-4 to +4): tone of the window's headlines (+/-2 at most) plus analyst upgrades/downgrades
and price-target changes (+/-2 at most).
Until 2026-11-24 it also counted three trend signals (price vs 50-day average, 50-day vs 200-day
average, 3-month return; +/-1 each, so -7 to +7). They were removed because
over 2017-2026 they did not predict the next week, month or 3 months (scripts/lean_backtest.py
Part A, scripts/odds_research.py). lean_backtest.py's Part B used the old 7-point score.
"""

from __future__ import annotations

import re

# Names the dashboard always scores (plus the watchlist and the window's biggest movers).
POPULAR = ["NVDA", "TSLA", "AAPL", "AMD", "MU", "INTC", "MSTR", "GOOGL", "AMZN", "MSFT", "META", "NFLX", "AVGO",
           "PLTR", "SOFI", "HOOD", "COIN", "ORCL", "CRM", "ADBE", "COST", "LULU", "NKE", "FDX", "MRVL", "SMCI", "ARM",
           "TSM", "BABA", "UBER", "SHOP", "SNOW", "CRWD", "PANW", "DIS", "BA", "JPM", "BAC", "WMT", "XOM", "LLY", "UNH",
           "GME", "RIVN", "NIO", "SNDK", "WDC", "DELL", "IBM", "MDB", "OKTA", "ZS", "ACN", "GIS", "KMX", "CCL", "DKS",
           "ULTA", "S", "AI", "V", "MA", "JNJ", "PFE", "MRK", "ABBV", "CVX", "KO", "PEP", "MCD", "HD", "CAT", "GS", "C"]
FUND = re.compile(r"(?i)\b(ETF|ETN|fund|daily|[0-9](\.[0-9]+)?x|bull|bear|leveraged|inverse|proshares|direxion|"
                  r"graniteshares|tradr|defiance|t-rex|yieldmax|ishares|spdr|invesco|vaneck|trust)\b")
TAGS = [("Deal", r"acquir|acquisition|merger|takeover|buyout|\bstake\b|to buy\b"),
        ("Probe / legal", r"probe|investigat|subpoena|\bSEC\b|\bDOJ\b|antitrust|lawsuit|\bsues\b|\bsued\b|settle|fraud|indict|verdict"),
        ("Leadership", r"\bCEO\b|chief executive|\bCFO\b|resign|ousted|\boust\b|fired|reinstat|step(s|ping)? down|appoint"),
        ("Analyst", r"upgrade|downgrade|price target|initiates|reiterates|maintains .* rating|outperform|underperform"),
        ("Results / guidance", r"results|earnings|guidance|forecast|outlook|quarter"),
        ("Rules / approvals", r"tariff|export|\bban\b|approv|\bFDA\b|recall|halt|delist|sanction")]
BIG = re.compile(r"(?i)\b(ceo|chief executive|resign|ousted|oust|fired|reinstat|step(s|ping)? down|probe|investigat|"
                 r"subpoena|SEC\b|DOJ|antitrust|lawsuit|sues|sued|settle|FDA|approv|recall|acquir|acquisition|merger|"
                 r"takeover|buyout|guidance|downgrade|upgrade|price target|tariff|export|ban\b|halt|bankrupt|split|"
                 r"offering|layoff|short seller|fraud|delist|indict|forecast|results|verdict|sanction)")
POS = re.compile(r"(?i)\b(upgrade[sd]?|raises?|raised|beats?|tops|record|surges?|soars?|jumps?|rall(y|ies)|wins?|"
                 r"awarded|approv(al|es|ed)|partnership|buyback|repurchase|reinstat\w*|outperform|overweight|"
                 r"strong buy|exceeds?|expands?|secures?)\b")
NEG = re.compile(r"(?i)\b(downgrade[sd]?|cuts?|lowers?|lowered|miss(es|ed)?|probe|investigat\w*|lawsuit|sues|sued|"
                 r"recall\w*|resign\w*|ousted|fired|delay\w*|halt\w*|ban(s|ned)?|fraud|short seller|layoffs?|"
                 r"plunges?|slumps?|tumbles?|warns?|warning|subpoena|antitrust|bankrupt\w*|default|underperform|"
                 r"underweight|sell rating|administration)\b")
PT = re.compile(r"(?i)price target.*?\bto \$([\d,.]+).*?\bfrom \$([\d,.]+)")
# Analyst headlines often carry the broker's own ticker ("Citi Lowers Price Target on Salesforce" is tagged C).
BROKERS = {"C": r"Citi", "GS": r"Goldman", "JPM": r"J\.? ?P\.? ?Morgan", "MS": r"Morgan Stanley",
           "BAC": r"BofA|Bank of America", "WFC": r"Wells Fargo", "UBS": r"UBS", "BCS": r"Barclays", "DB": r"Deutsche",
           "RJF": r"Raymond James", "SF": r"Stifel", "JEF": r"Jefferies", "EVR": r"Evercore", "PIPR": r"Piper",
           "MFG": r"Mizuho", "TD": r"TD ", "RY": r"RBC", "BMO": r"BMO", "HSBC": r"HSBC", "NMR": r"Nomura",
           "COWN": r"Cowen", "OPY": r"Oppenheimer", "BNS": r"Scotia", "CM": r"CIBC", "KEY": r"KeyBanc", "TFC": r"Truist"}
ANALYST_WORDS = re.compile(r"(?i)price target|rating|upgrade|downgrade|initiates|reiterates|maintains|coverage")
UPDN = re.compile(r"(?i)\b(upgrade|downgrade)")


def classify(n: dict) -> dict:
    h = n.get("headline", "")
    syms = list(n.get("symbols", []))
    if ANALYST_WORDS.search(h):
        syms = [s for s in syms if not (s in BROKERS and re.match(BROKERS[s], h))]
    tag = next((t for t, pat in TAGS if re.search(pat, h, re.I)), "Other")
    tone, analyst = 0, 0
    m = PT.search(h)
    if m:
        try:
            new, old = float(m.group(1).replace(",", "")), float(m.group(2).replace(",", ""))
            tone = analyst = 1 if new > old else -1 if new < old else 0
        except ValueError:
            pass
    else:
        ud = UPDN.search(h)
        if ud:
            tone = analyst = 1 if ud.group(1).lower() == "upgrade" else -1
        else:
            p, q = bool(POS.search(h)), bool(NEG.search(h))
            tone = 1 if p and not q else -1 if q and not p else 0
    return {"id": n.get("id"), "headline": h, "url": n.get("url"), "time": n.get("created_at"), "source": n.get("source"),
            "symbols": syms, "slice": n.get("_slice", 0), "tag": tag, "tone": tone, "analyst": analyst, "big": bool(BIG.search(h))}


def lean(m: dict, news_items: list[dict], detail: bool = False) -> dict:
    """News lean for one stock: -4 (all negative) to +4 (all positive), with the reasons.
    m only needs "sym". The trend signals were removed on 2026-11-24 (see the module note).
    detail=True (the stock page) adds the headlines behind the score and the counts for each half (2026-12-02)."""
    score, why = 0, []
    mine = [n for n in news_items if m["sym"] in n["symbols"] and len(n["symbols"]) <= 3]
    t = max(-2, min(2, sum(n["tone"] for n in mine if not n["analyst"])))
    a = max(-2, min(2, sum(n["analyst"] for n in mine)))
    news_pos = sum(1 for n in mine if n["tone"] > 0 and not n["analyst"])
    news_neg = sum(1 for n in mine if n["tone"] < 0 and not n["analyst"])
    raises, cuts = sum(1 for n in mine if n["analyst"] > 0), sum(1 for n in mine if n["analyst"] < 0)
    if t:
        score += t
        why.append(f"news: {news_pos} positive, {news_neg} negative")
    if a:
        score += a
        why.append(f"analysts: {raises} raising, {cuts} cutting")
    pos = sum(1 for n in mine if n["tone"] > 0)          # used to order ties in the lists
    neg = sum(1 for n in mine if n["tone"] < 0)
    out = {"score": score, "why": why, "pos": pos, "neg": neg}
    if detail:
        scored = sorted((n for n in mine if n["tone"] or n["analyst"]), key=lambda n: n.get("time") or "", reverse=True)
        out.update({"tone_pts": t, "analyst_pts": a, "news_pos": news_pos, "news_neg": news_neg, "raises": raises, "cuts": cuts,
                    "neutral": len(mine) - len(scored), "n": len(mine),
                    "items": [{"h": n["headline"], "u": n.get("url"), "t": n.get("time"), "src": n.get("source"),
                               "tone": n["tone"], "analyst": n["analyst"]} for n in scored[:60]]})
    return out


# Insider filings (Form 4): who counts as an insider worth following. Same rules as scripts/insider_backtest.py.
OFFICER = re.compile(r"(?i)\b(?:CEO|CFO|COO|CTO|CAO|CIO|GC|Pres|President|Dir|Director|COB|Chairman|VP|EVP|SVP|"
                     r"Officer|Chief|Treas|Treasurer|Sec|Secretary)\b")
CEO_CFO = re.compile(r"(?i)\b(?:CEO|CFO|Chief Executive|Chief Financial)\b")
