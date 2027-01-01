# SPDX-License-Identifier: AGPL-3.0-only
"""One calendar year for one birth chart, calculated with Stellium (https://github.com/katelouie/stellium, AGPL-3.0)
and the Swiss Ephemeris.

A separate program: reads JSON on stdin and writes JSON on stdout.
  in:  {"year": 2027, "timeZone": "Europe/Paris", "utc": "1990-03-14T08:25:00", "born": "1990-03-14", "lat": 48.85, "lng": 2.35}
  out: {"sect", "ascendant", "natal", "birthday", "profections", "places", "transits", "eclipses", "moons", "retrogrades",
        "progressedMoon", "birthdayMoon"}
Two optional inputs serve the monthly horoscope: "quick" (a month such as "2027-01", or "2027") adds the days
faster planets reach the birth chart in that time, and "timeKnown": false counts houses from the Sun's sign and leaves out what needs a birth time.
Dates are local to timeZone. Houses are whole signs counted from the Ascendant, as in the releasing reports.
"""
import json
import sys
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import swisseph as swe
from stellium import ChartBuilder
from stellium.planner.almanac import find_lunations, find_progressed_moon, find_retrogrades
from stellium.returns import ReturnBuilder

SIGNS = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"]
RULERS = ["Mars", "Venus", "Mercury", "Moon", "Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Saturn", "Jupiter"]
SLOW = {"Jupiter": swe.JUPITER, "Saturn": swe.SATURN, "Uranus": swe.URANUS, "Neptune": swe.NEPTUNE, "Pluto": swe.PLUTO}
# The true node, as in Pythia's birth charts, and the mean Black Moon.
SEEKERS = {"Chiron": swe.CHIRON, "North Node": swe.TRUE_NODE, "Lilith": swe.MEAN_APOG}
WOBBLE = 25  # days: the true node sways back and forth, so crossings closer together than this count as one
RETROGRADE = {"Mercury": swe.MERCURY, "Venus": swe.VENUS, "Mars": swe.MARS}
POINTS = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "ASC", "MC"]
ASPECTS = {0: "conjunction", 60: "sextile", 90: "square", 120: "trine", 180: "opposition"}
QUICK = {"Sun": swe.SUN, "Mercury": swe.MERCURY, "Venus": swe.VENUS, "Mars": swe.MARS}
ORB = 1.0  # degrees each side of exact in which a transit counts as active
PAD = 200  # days searched on each side of the year, so a transit under way on January 1 keeps its real start


def wrap(degrees):
    return (degrees + 180) % 360 - 180


def julian(day, zone):
    noon = datetime(day.year, day.month, day.day, 12, tzinfo=zone).astimezone(timezone.utc)
    return swe.julday(noon.year, noon.month, noon.day, noon.hour + noon.minute / 60)


def local(jd, zone):
    return (datetime(2000, 1, 1, 12, tzinfo=timezone.utc) + timedelta(days=jd - 2451545.0)).astimezone(zone).date()


def longitude(body, jd):
    return swe.calc_ut(jd, body, swe.FLG_SWIEPH)[0][0]


def quick(natal, points, period, zone):
    """The days in one month or year when the Sun, Mercury, Venus and Mars reach a point in the birth chart."""
    whole_year = len(period) == 4
    start = date.fromisoformat(period + ("-01-01" if whole_year else "-01"))
    days = [start + timedelta(days=i) for i in range(-1, 367 if whole_year else 32)]
    found = []
    for planet, body in QUICK.items():
        path = [longitude(body, julian(d, zone)) for d in days]
        for point in points:
            for angle in (0, 90, 120, 180):
                for target in {round((natal[point] + side * angle) % 360, 9) for side in (1, -1)}:
                    off = [wrap(x - target) for x in path]
                    for i in range(len(off) - 1):
                        if off[i] * off[i + 1] <= 0 and abs(off[i] - off[i + 1]) < 5:
                            day = days[i] if abs(off[i]) < abs(off[i + 1]) else days[i + 1]
                            if str(day).startswith(period):
                                found.append({"date": str(day), "planet": planet, "point": point, "aspect": ASPECTS[angle]})
    return sorted(found, key=lambda x: x["date"])


def transits(natal, points, days, zone, first, last):
    found = []
    for planet, body in {**SLOW, **SEEKERS}.items():
        path = [longitude(body, julian(d, zone)) for d in days]
        # The slowest planets also matter when they reach their own place, a milestone everyone shares by age.
        for point in points + ([planet] if planet not in points else []):
            for angle, name in ASPECTS.items():
                if angle == 60 and planet in SEEKERS:
                    continue  # too faint to mention
                for target in {round((natal[point] + side * angle) % 360, 9) for side in (1, -1)}:
                    off = [wrap(x - target) for x in path]
                    near = [i for i, x in enumerate(off) if abs(x) <= ORB]
                    if not near:
                        continue
                    # One transit can come and go up to five times as the planet turns; keep them together.
                    spells = [[near[0], near[0]]]
                    for i in near[1:]:
                        if i <= spells[-1][1] + (WOBBLE if planet == "North Node" else 1):
                            spells[-1][1] = i
                        else:
                            spells.append([i, i])
                    windows = [(days[a], days[b]) for a, b in spells if days[b] >= first and days[a] <= last]
                    if not windows:
                        continue
                    exact = [days[i] if abs(off[i]) < abs(off[i + 1]) else days[i + 1] for i in near
                             if i + 1 < len(off) and off[i] * off[i + 1] <= 0 and abs(off[i] - off[i + 1]) < 5]
                    if planet == "North Node":
                        exact = [d for i, d in enumerate(exact) if not i or (d - exact[i - 1]).days > WOBBLE]
                    closest = min((i for i in near if first <= days[i] <= last), key=lambda i: abs(off[i]))
                    found.append({"planet": planet, "point": point, "aspect": name,
                                  "windows": [[str(a), str(b)] for a, b in windows],
                                  "exact": [str(d) for d in sorted(set(exact)) if first <= d <= last],
                                  "peak": str(days[closest]), "off": round(abs(off[closest]), 2)})
    return found


def eclipses(natal, points, zone, first, last, house):
    found = []
    for solar in (True, False):
        jd = julian(first, zone) - 1
        while True:
            search = swe.sol_eclipse_when_glob if solar else swe.lun_eclipse_when
            flags, times = search(jd, swe.FLG_SWIEPH, 0)
            day = local(times[0], zone)
            if day > last:
                break
            jd = times[0] + 10
            if day < first:
                continue
            # Hybrid eclipses carry other flags too, so they are checked first.
            kind = next(name for flag, name in ((swe.ECL_ANNULAR_TOTAL, "hybrid"), (swe.ECL_TOTAL, "total"), (swe.ECL_ANNULAR, "annular"),
                                                (swe.ECL_PARTIAL, "partial"), (swe.ECL_PENUMBRAL, "penumbral")) if flags & flag)
            at = longitude(swe.SUN if solar else swe.MOON, times[0])
            touches = [p for p in points if min(abs(wrap(at - natal[p])), abs(wrap(at - natal[p] - 180))) <= 3]
            found.append({"date": str(day), "body": "solar" if solar else "lunar", "kind": kind, "sign": SIGNS[int(at // 30)], "house": house(at), "touches": touches})
    return sorted(found, key=lambda e: e["date"])


def places(days, zone, first, last, house):
    """Which part of life each planet moves through, as spells inside the year."""
    result = {}
    for name, body in {**QUICK, **SLOW, **SEEKERS}.items():
        rows = []
        for d in days:
            if not first <= d <= last:
                continue
            at = longitude(body, julian(d, zone))
            sign = SIGNS[int(at // 30)]
            if rows and rows[-1]["sign"] == sign:
                rows[-1]["end"] = str(d)
            else:
                rows.append({"sign": sign, "house": house(at), "start": str(d), "end": str(d)})
        if name == "North Node":  # drop short returns to the sign it is leaving
            steady = []
            for i, r in enumerate(rows):
                brief = (date.fromisoformat(r["end"]) - date.fromisoformat(r["start"])).days < WOBBLE and 0 < i < len(rows) - 1
                if steady and (brief or steady[-1]["sign"] == r["sign"]):
                    steady[-1]["end"] = r["end"]
                else:
                    steady.append(r)
            rows = steady
        result[name] = rows
    return result


def birthday_in(born, year):
    try:
        return born.replace(year=year)
    except ValueError:  # February 29
        return date(year, 3, 1)


def main():
    data = json.load(sys.stdin)
    year, zone = data["year"], ZoneInfo(data["timeZone"])
    born = datetime.fromisoformat(data["utc"]).replace(tzinfo=timezone.utc)
    chart = ChartBuilder.from_details(born, (float(data["lat"]), float(data["lng"]))).calculate()
    natal = {p: chart.get_object(p).longitude for p in POINTS + ["Uranus", "Neptune", "Pluto"]}
    at_birth = swe.julday(born.year, born.month, born.day, born.hour + born.minute / 60 + born.second / 3600)
    natal.update({name: longitude(body, at_birth) for name, body in SEEKERS.items()})
    timed = data.get("timeKnown", True)
    points = POINTS if timed else [p for p in POINTS if p not in ("ASC", "MC", "Moon")]
    rising = int(natal["ASC" if timed else "Sun"] // 30)

    def house(at):
        return (int(at // 30) - rising) % 12 + 1

    first, last = date(year, 1, 1), date(year, 12, 31)
    days = [first + timedelta(days=i) for i in range(-PAD, (last - first).days + PAD + 1)]

    birthday = birthday_in(date.fromisoformat(data["born"]), year)
    age = year - int(data["born"][:4])
    profections = []
    for years, start, end in ((age - 1, first, birthday - timedelta(days=1)), (age, birthday, last)):
        if years < 0 or start > end:
            continue
        sign = (rising + years) % 12
        profections.append({"age": years, "house": years % 12 + 1, "sign": SIGNS[sign], "ruler": RULERS[sign], "start": str(start), "end": str(end)})

    moon = find_progressed_moon(chart, first, last)
    back = ReturnBuilder.solar(chart, year=year).calculate().get_object("Moon").longitude
    json.dump({
        "sect": chart.sect, "ascendant": SIGNS[rising], "birthday": str(birthday), "profections": profections,
        "natal": {p: {"sign": SIGNS[int(x // 30)], "house": house(x)} for p, x in natal.items()},
        "places": places(days, zone, first, last, house),
        "transits": transits(natal, points, days, zone, first, last),
        "eclipses": eclipses(natal, points, zone, first, last, house),
        "quick": quick(natal, points, data["quick"], zone) if data.get("quick") else [],
        "moons": [{"date": str(m.date), "phase": m.phase, "sign": m.sign, "house": (SIGNS.index(m.sign) - rising) % 12 + 1}
                  for m in find_lunations(chart, first, last, data["timeZone"])],
        "retrogrades": [{"planet": r.planet, "start": str(r.station_retrograde), "end": str(r.station_direct),
                         "house": house(longitude(RETROGRADE[r.planet], julian(max(r.station_retrograde, first), zone)))}
                        for r in find_retrogrades(first, last, data["timeZone"]) if r.planet in RETROGRADE],
        "progressedMoon": moon and {"sign": moon.start_sign, "house": (SIGNS.index(moon.start_sign) - rising) % 12 + 1,
                                    "changes": str(moon.ingress_date) if moon.ingress_date else None, "next": moon.ingress_sign,
                                    "nextHouse": (SIGNS.index(moon.ingress_sign) - rising) % 12 + 1 if moon.ingress_sign else None},
        "birthdayMoon": {"sign": SIGNS[int(back // 30)], "house": house(back)},
    }, sys.stdout)


if __name__ == "__main__":
    main()
