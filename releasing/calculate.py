# SPDX-License-Identifier: AGPL-3.0-only
"""Zodiacal releasing periods, calculated with Stellium (https://github.com/katelouie/stellium, AGPL-3.0).

A separate program: reads JSON on stdin and writes JSON on stdout.
  in:  {"now": "2026-12-30", "from": optional, "to": optional, "charts": [{"utc": "1946-07-06T11:26:00", "lat": 41.3, "lng": -72.9}]}
  out: {"charts": [{"sect", "ascendant", "lots": {"Spirit": {...}, "Fortune": {...}}} or {"error"}]}
"""
import json
import sys
from datetime import datetime, timedelta, timezone

from stellium import ChartBuilder
from stellium.engines.releasing import ZodiacalReleasingEngine

LIFESPAN = 100


def row(p):
    return {"sign": p.sign, "start": p.start.strftime("%Y-%m-%d"), "end": p.end.strftime("%Y-%m-%d"),
            "fromFortune": p.angle_from_lot, "loosing": bool(p.is_loosing_bond)}


def one(chart, now, start, end):
    born = datetime.fromisoformat(chart["utc"]).replace(tzinfo=timezone.utc)
    c = ChartBuilder.from_details(born, (float(chart["lat"]), float(chart["lng"]))).calculate()
    out = {"sect": c.sect, "lots": {}}
    for lot in ("Spirit", "Fortune"):
        e = ZodiacalReleasingEngine(c, lot=f"Part of {lot}", max_level=3, lifespan=LIFESPAN)
        levels = e.calculate_all_periods()
        near = [p for p in levels[3] if p.end > start and p.start < end]
        out["lots"][lot] = {"sign": e.lot_position.sign, "startSign": e.lot_sign, "fortuneSign": e.fortune_sign,
                            "l1": [row(p) for p in levels[1]], "l2": [row(p) for p in levels[2]],
                            "l3": [row(p) for p in near],
                            # The next short turning point, even when it falls after the window.
                            "nextShortLoosing": next((row(p) for p in levels[3] if p.is_loosing_bond and p.start >= start), None),
                            "now": [next((row(p) for p in levels[n] if p.start <= now < p.end), None) for n in (1, 2, 3)]}
    return out


def main():
    data = json.load(sys.stdin)
    def day(key):
        return datetime.fromisoformat(data[key]).replace(tzinfo=timezone.utc)

    now = day("now")
    # The shortest periods are only listed for this window.
    start = day("from") if data.get("from") else now - timedelta(days=90)
    end = day("to") if data.get("to") else now + timedelta(days=365)
    result = []
    for chart in data["charts"]:
        try:
            result.append(one(chart, now, start, end))
        except Exception as e:  # one bad chart must not lose the others
            result.append({"error": f"{type(e).__name__}: {e}"})
    json.dump({"charts": result}, sys.stdout)


if __name__ == "__main__":
    main()
