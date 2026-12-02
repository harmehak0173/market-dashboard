"""Live prices (added 2026-12-01: the user said the dashboard's prices were behind).

Alpaca's free plan delays full-market (SIP) data by 15 minutes but sends real-time trades from the IEX exchange: over
one WebSocket for up to 30 symbols at a time (checked 2026-12-01: a 31st symbol gets "symbol limit exceeded"), and as
REST snapshots for any symbol. IEX handles only a few percent of US volume, so on a quiet stock its last trade can be a
few seconds old or a few cents off the full market; on busy names it moves with the market.

Symbols on screen are ranked: the open stock page first, then the index tiles and the watchlist, then everything else.
The top 30 are streamed; the rest come from snapshots refreshed at most every 5 seconds.
"""

from __future__ import annotations

import asyncio
import json
import threading
import time
from datetime import datetime, timezone
from typing import Callable

STREAM = "wss://stream.data.alpaca.markets/v2/iex"
SNAPSHOTS = "https://data.alpaca.markets/v2/stocks/snapshots"


class LivePrices:
    MAX = 30

    def __init__(self, keys: dict, get: Callable, active: Callable[[], bool]):
        self.keys, self.get, self.active = keys, get, active
        self.last: dict[str, tuple[float, str]] = {}          # streamed: symbol -> (price, trade time)
        self.snap: dict[str, tuple[float, float, str]] = {}   # snapshot: symbol -> (fetched at, price, trade time)
        self.want: dict[str, list] = {}                      # symbol -> [priority, last asked]
        self.subs: set[str] = set()
        self.lock = threading.Lock()
        self.status = {"state": "starting"}

    # -- what the pages ask for
    def need(self, syms, prio: int = 1) -> None:
        now = time.time()
        with self.lock:
            for s in syms:
                w = self.want.get(s)
                self.want[s] = [min(prio, w[0]) if w and now - w[1] < 60 else prio, now]

    def _target(self) -> set[str]:
        now = time.time()
        with self.lock:
            ranked = sorted((p, -t, s) for s, (p, t) in self.want.items() if now - t < 90)
        return {s for _, _, s in ranked[: self.MAX]}

    def prices(self, syms: list[str]) -> dict:
        """Latest trade per symbol: the stream if subscribed, else a snapshot (fetched now if older than 5 s)."""
        now, out, missing = time.time(), {}, []
        with self.lock:
            for s in syms:
                if s in self.subs and s in self.last:
                    p, t = self.last[s]
                    out[s] = {"p": p, "t": t, "src": "stream"}
                    continue
                sn = self.snap.get(s)
                if sn and now - sn[0] < 5:
                    out[s] = {"p": sn[1], "t": sn[2], "src": "snapshot"}
                else:
                    missing.append(s)
        for i in range(0, len(missing), 100):
            chunk = missing[i:i + 100]
            try:
                js = self.get(SNAPSHOTS, {"symbols": ",".join(chunk), "feed": "iex"}) or {}
            except Exception:
                js = {}
            with self.lock:
                for s in chunk:
                    lt = (js.get(s) or {}).get("latestTrade") or {}
                    if lt.get("p"):
                        self.snap[s] = (now, float(lt["p"]), lt.get("t"))
                        out[s] = {"p": float(lt["p"]), "t": lt.get("t"), "src": "snapshot"}
                    elif s in self.snap:                          # keep showing the older value
                        out[s] = {"p": self.snap[s][1], "t": self.snap[s][2], "src": "snapshot"}
        return out

    # -- the stream
    async def _sync(self, ws) -> None:
        while True:
            target = self._target() if self.active() else set()
            with self.lock:
                add, drop = target - self.subs, self.subs - target
            if drop:
                await ws.send(json.dumps({"action": "unsubscribe", "trades": sorted(drop)}))
                with self.lock:
                    self.subs -= drop
            if add:
                await ws.send(json.dumps({"action": "subscribe", "trades": sorted(add)}))
                with self.lock:
                    self.subs |= add
            await asyncio.sleep(1.0)

    async def _stream(self) -> None:
        import websockets

        wait = 2
        while True:
            syncer = None
            try:
                self.status = {"state": "connecting"}
                async with websockets.connect(STREAM, ping_interval=20, ping_timeout=20, open_timeout=20, max_size=None) as ws:
                    await ws.recv()
                    await ws.send(json.dumps({"action": "auth", "key": self.keys["APCA-API-KEY-ID"],
                                              "secret": self.keys["APCA-API-SECRET-KEY"]}))
                    reply = json.loads(await ws.recv())
                    if not any(m.get("msg") == "authenticated" for m in reply):
                        raise RuntimeError(f"not authenticated: {reply}")
                    with self.lock:
                        self.subs = set()
                    self.status = {"state": "live", "since": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
                    wait = 2
                    syncer = asyncio.create_task(self._sync(ws))
                    async for raw in ws:
                        for m in json.loads(raw):
                            if m.get("T") == "t":
                                with self.lock:
                                    self.last[m["S"]] = (float(m["p"]), m.get("t"))
                            elif m.get("T") == "error":
                                if m.get("code") == 405:           # over the symbol limit: stream fewer
                                    self.MAX = max(10, self.MAX - 5)
                                else:
                                    raise RuntimeError(f"{m.get('code')} {m.get('msg')}")
            except Exception as exc:
                msg = str(exc)
                self.status = {"state": "retrying", "note": msg[:160]}
                await asyncio.sleep(60 if "406" in msg or "limit" in msg else wait)
                wait = min(60, wait * 2)
            finally:
                if syncer:
                    syncer.cancel()
                with self.lock:
                    self.subs = set()

    def start(self) -> None:
        threading.Thread(target=lambda: asyncio.run(self._stream()), daemon=True).start()
