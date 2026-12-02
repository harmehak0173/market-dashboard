"""Small Alpaca market-data client: reads keys from the Trading folder's .env file,
handles paging and the free plan's rate limit (200 requests a minute).

Used by other scripts; run directly to check the connection:
    .venv\\Scripts\\python.exe scripts\\alpaca_data.py
"""

from __future__ import annotations

import time
from pathlib import Path

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parent.parent
DATA_URL = "https://data.alpaca.markets/v2"
TRADING_URL = "https://paper-api.alpaca.markets/v2"


def _keys() -> dict[str, str]:
    vals = {}
    for line in (ROOT / ".env").read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            vals[k.strip()] = v.strip()
    return {"APCA-API-KEY-ID": vals["ALPACA_API_KEY_ID"], "APCA-API-SECRET-KEY": vals["ALPACA_API_SECRET_KEY"]}


class Alpaca:
    def __init__(self, min_interval: float = 0.31):
        self.s = requests.Session()
        self.s.headers.update(_keys())
        self.min_interval = min_interval        # ~194 requests a minute, under the 200 limit
        self._last = 0.0
        self.calls = 0

    def get(self, url: str, params: dict | None = None) -> dict | list:
        for attempt in range(8):
            wait = self.min_interval - (time.time() - self._last)
            if wait > 0:
                time.sleep(wait)
            self._last = time.time()
            self.calls += 1
            try:
                r = self.s.get(url, params=params, timeout=60)
            except requests.RequestException:
                time.sleep(2 ** attempt)
                continue
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(min(60, 2 ** attempt * 2))
                continue
            r.raise_for_status()
            return r.json()
        raise RuntimeError(f"Alpaca request kept failing: {url} {params}")

    def account(self) -> dict:
        return self.get(f"{TRADING_URL}/account")

    def assets(self, status: str) -> pd.DataFrame:
        rows = self.get(f"{TRADING_URL}/assets", {"status": status, "asset_class": "us_equity"})
        return pd.DataFrame(rows)

    def trades(self, symbols: list[str], start: str, end: str, feed: str = "sip") -> pd.DataFrame:
        """Every individual trade (tick) for `symbols` between start and end (ISO, UTC)."""
        out, token = [], None
        while True:
            params = {"symbols": ",".join(symbols), "start": start, "end": end, "limit": 10000, "feed": feed}
            if token:
                params["page_token"] = token
            js = self.get(f"{DATA_URL}/stocks/trades", params)
            for sym, rows in (js.get("trades") or {}).items():
                if rows:
                    df = pd.DataFrame(rows)
                    df["symbol"] = sym
                    out.append(df)
            token = js.get("next_page_token")
            if not token:
                break
        if not out:
            return pd.DataFrame(columns=["symbol", "t", "p", "s", "c", "i"])
        df = pd.concat(out, ignore_index=True)
        df["t"] = pd.to_datetime(df["t"], utc=True, format="ISO8601")
        return df[["symbol", "t", "p", "s", "c", "i"]]

    def bars(self, symbols: list[str], timeframe: str, start: str, end: str,
             adjustment: str = "raw", feed: str = "sip") -> pd.DataFrame:
        """All bars for `symbols` between start and end (ISO times, UTC unless offset given)."""
        out, token = [], None
        while True:
            params = {"symbols": ",".join(symbols), "timeframe": timeframe, "start": start, "end": end,
                      "limit": 10000, "adjustment": adjustment, "feed": feed}
            if token:
                params["page_token"] = token
            js = self.get(f"{DATA_URL}/stocks/bars", params)
            for sym, rows in (js.get("bars") or {}).items():
                if rows:
                    df = pd.DataFrame(rows)
                    df["symbol"] = sym
                    out.append(df)
            token = js.get("next_page_token")
            if not token:
                break
        if not out:
            return pd.DataFrame(columns=["symbol", "t", "o", "h", "l", "c", "v"])
        df = pd.concat(out, ignore_index=True)
        df["t"] = pd.to_datetime(df["t"], utc=True, format="ISO8601")
        return df[["symbol", "t", "o", "h", "l", "c", "v"]]


if __name__ == "__main__":
    a = Alpaca()
    acct = a.account()
    print("Connected. Paper account status:", acct.get("status"), "| currency:", acct.get("currency"))
    d = a.bars(["AAPL", "SIVB"], "1Day", "2022-12-01T00:00:00Z", "2023-03-15T00:00:00Z")
    print("Daily bars returned:", d.groupby("symbol").size().to_dict(),
          "(SIVB = Silicon Valley Bank, delisted in March 2023: data for it means delisted stocks are included)")
    m = a.bars(["AAPL"], "5Min", "2024-03-05T14:30:00Z", "2024-03-05T14:45:00Z")
    print("5-minute bars sample:\n", m.to_string(index=False))
