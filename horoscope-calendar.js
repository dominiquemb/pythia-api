// The transit calendar shown with the monthly and yearly horoscopes: what happens on each day, and what is under way.
const library = require("./horoscope-interpretations");
const { hasKnownTime } = require("./synastry-houses");
const { toInput } = require("./zodiacal-releasing");
const { isPlus } = require("./plus");
const { YEARS, createHandler, calculate, prepare, brief, phrase, httpError, capital, list, readTimeZone, birthDate } = require("./horoscope-report");

const quickKind = (t) => (t.aspect === "trine" || (t.aspect === "conjunction" && t.planet !== "Mars") ? "easy" : "hard");
const POINT = { ASC: "Ascendant", MC: "Midheaven" };
const names = (t) => {
  const point = POINT[t.point] || t.point;
  return { short: `${t.planet} ${t.aspect} ${point}`, title: `${t.planet} ${t.aspect} your ${POINT[t.point] ? point : `birth ${point}`}` };
};

/**
 * Everything dated in one month ("2027-01") or year ("2027").
 * events: { date, kind: easy | hard | moon | sky, short, title, text }; spans: slow transits under way, with their dates.
 */
function calendarOf(chart, period) {
  const inside = (date) => date.startsWith(period);
  const events = [];
  const add = (date, kind, short, title, text) => { if (inside(date)) events.push({ date, kind, short, title, text }); };

  for (const e of chart.eclipses) add(e.date, "moon", `${capital(e.body)} eclipse`, `${capital(e.kind)} ${e.body} eclipse in ${e.sign}`,
    `It draws attention to ${phrase(e.house)}${e.touches.length ? " and touches your own chart, so you are likely to notice it" : ""}.`);
  for (const m of chart.moons) if (!chart.eclipses.some((e) => e.date === m.date)) {
    add(m.date, "moon", `${capital(m.phase)} moon`, `${capital(m.phase)} moon in ${m.sign}`, m.phase === "new" ? `A good moment to ${library.houses[m.house].new}.` : `It ${library.houses[m.house].full}.`);
  }
  const slow = prepare(chart);
  for (const t of slow) for (const date of t.exact) { const n = names(t); add(date, t.kind, n.short, n.title, `${capital(brief(t))}. A slower influence, at its strongest today.`); }
  for (const t of chart.quick) { const n = names(t), kind = quickKind(t); add(t.date, kind, n.short, n.title, `${capital(library.quick[t.planet][t.point][kind === "easy" ? 0 : 1])}.`); }
  for (const r of chart.retrogrades) {
    add(r.start, "sky", `${r.planet} retrograde`, `${r.planet} turns retrograde`, library.retrogrades[r.planet][0]);
    add(r.end, "sky", `${r.planet} direct`, `${r.planet} turns direct`, `Matters of ${phrase(r.house)} can move forward again.`);
  }
  for (const [planet, spells] of Object.entries(chart.places)) for (const s of spells) {
    if (!s.start.endsWith("-01-01")) add(s.start, "sky", `${planet} in ${s.sign}`, `${planet} enters ${s.sign}`, `Its focus turns to ${phrase(s.house)}.`);
  }
  add(chart.birthday, "sky", "Birthday", "Your birthday", `The theme of your year turns to ${phrase(chart.profections.at(-1).house)}.`);

  const last = period.length === 4 ? `${period}-12-31` : `${period}-31`, first = period.length === 4 ? `${period}-01-01` : `${period}-01`;
  const spans = slow.flatMap((t) => t.windows.filter(([a, b]) => a <= last && b >= first).map(([start, end]) => ({ start, end, kind: t.kind, title: names(t).title, text: `${capital(brief(t))}.` })));
  const order = { moon: 0, sky: 2 };
  events.sort((a, b) => a.date.localeCompare(b.date) || (order[a.kind] ?? 1) - (order[b.kind] ?? 1));
  return { period, events, spans };
}

function registerHoroscopeCalendarRoutes(app, { pool, supabase }) {
  const handle = createHandler({ pool, supabase });

  // The year's calendar goes with the yearly horoscope: for Plus members, and for anyone who already has that horoscope.
  app.get("/api/horoscopes/calendar", handle(async (req, res, { userId, conn }) => {
    const eventId = Number(req.query.eventId), year = Number(req.query.year);
    if (!Number.isInteger(eventId)) throw httpError(400, "Choose one of your saved charts.");
    if (!YEARS.includes(year)) throw httpError(400, `The calendar is available for ${list(YEARS.map(String))}.`);
    if (!(await isPlus(conn, userId))) {
      const [mine] = await conn.query("SELECT id FROM horoscope_reports WHERE user_id = ? AND event_id = ? AND year = ? LIMIT 1", [userId, eventId, year]);
      if (!mine) throw httpError(403, "The yearly calendar is part of Pythia Plus.", { plusRequired: true });
    }
    const [event] = await conn.query("SELECT event_id, label, event_data FROM astro_event_data WHERE event_id = ? AND user_id = ?", [eventId, userId]);
    if (!event) throw httpError(404, "That saved chart wasn’t found.");
    let natal = event.event_data;
    if (typeof natal === "string") { try { natal = JSON.parse(natal); } catch { natal = null; } }
    const input = hasKnownTime(natal) ? toInput({ event_data: natal }) : null;
    if (!input) throw httpError(422, "The yearly calendar needs a chart with an exact birth time and place.");
    const chart = await calculate({ ...input, year, born: birthDate(natal, input.utc), timeZone: readTimeZone(req.query.timeZone), quick: String(year) });
    res.json(calendarOf(chart, String(year)));
  }));
}

module.exports = { registerHoroscopeCalendarRoutes, calendarOf, quickKind };
