const express = require("express");
const request = require("supertest");
const fs = require("node:fs");
const path = require("node:path");
const { registerHoroscopeRoutes, calculate, libraryReport, readTimeZone, birthDate } = require("../horoscope-report");
const library = require("../horoscope-interpretations");

const installed = fs.existsSync(path.join(__dirname, "../releasing/venv/bin/python"));
const real = installed ? test : test.skip;
const natal = { meta: { date: "1990-03-14 08:25:00 UTC", latitude: 48.85, longitude: 2.35, inputs: { year: 1990, month: 3, day: 14, time: "09:25" } }, houses: { system: "P", ascendant: 50, mc: 290 } };
const auth = (u = "u1") => ({ Authorization: "test-token-" + u });

function setup({ plus = true, chart = natal, ai, used = 0 } = {}) {
  const rows = [], log = [], prompts = [];
  let queries = used;
  const conn = {
    release() {}, beginTransaction: async () => log.push("begin"), commit: async () => log.push("commit"), rollback: async () => log.push("rollback"),
    query: async (sql, p) => {
      if (sql.includes("FROM plus_members")) return plus && p[0] === "u1" ? [{ 1: 1 }] : [];
      if (sql.includes("FROM astro_event_data")) return p[0] === 7 && p[1] === "u1" ? [{ event_id: 7, label: "Ana", event_data: JSON.stringify(chart) }] : [];
      if (sql.startsWith("INSERT INTO horoscope_reports")) { rows.push({ id: rows.length + 1, user_id: p[0], event_id: p[1], label: p[2], year: p[3], report: p[4], created_at: new Date() }); return { insertId: rows.length }; }
      if (sql.startsWith("SELECT id, event_id")) return rows.filter((r) => r.user_id === p[0]);
      if (sql.startsWith("DELETE")) { const i = rows.findIndex((r) => r.id === p[0] && r.user_id === p[1]); if (i >= 0) rows.splice(i, 1); return { affectedRows: i >= 0 ? 1 : 0 }; }
      if (sql.startsWith("SELECT queries_today")) return [{ queries_today: queries }];
      if (sql.includes("user_query_stats")) { if (sql.trim().startsWith("UPDATE")) queries++; return { affectedRows: 1 }; }
      throw new Error("unexpected SQL " + sql);
    },
  };
  const app = express();
  app.use(express.json());
  registerHoroscopeRoutes(app, {
    pool: { getConnection: async () => conn }, dailyQueryLimit: 5, getVertexGenerateContentUrl: () => "https://ai.test",
    getVertexClient: async () => ({ request: async (o) => { prompts.push(JSON.stringify(o)); return { data: { candidates: [{ finishReason: "STOP", content: { parts: [{ text: ai }] } }] } }; } }),
    supabase: { auth: { getUser: async (t) => { const m = /^test-token-(.+)$/.exec(t); return { data: { user: m ? { id: m[1] } : null } }; } } },
  });
  return { app, rows, log, prompts, queries: () => queries };
}
const post = (app, body) => request(app).post("/api/horoscopes").set(auth()).send({ eventId: 7, year: 2027, timeZone: "Europe/Paris", ...body });

beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));

test("only signed-in members can make horoscopes, only from their own charts and for the years on offer", async () => {
  expect((await request(setup().app).post("/api/horoscopes").send({})).status).toBe(401);
  const locked = await post(setup({ plus: false }).app);
  expect([locked.status, locked.body.plusRequired]).toEqual([403, true]);
  expect((await post(setup().app, { eventId: 8 })).status).toBe(404);
  expect((await post(setup().app, { year: 2031 })).status).toBe(400);
  const noTime = { ...natal, meta: { ...natal.meta, inputs: { ...natal.meta.inputs, time: "12:00" } } };
  expect((await post(setup({ chart: noTime }).app)).body.error).toMatch(/exact birth time/);
});

test("time zones and birthdays are read safely", () => {
  expect(["Europe/Paris", "America/Argentina/Ushuaia", "UTC", "Mars/Base", "../../etc", 5, undefined].map(readTimeZone)).toEqual(["Europe/Paris", "America/Argentina/Ushuaia", "UTC", "UTC", "UTC", "UTC", "UTC"]);
  expect(birthDate({ meta: { inputs: { year: 1990, month: 3, day: 14 } } }, "1990-03-15T02:00")).toBe("1990-03-14");
  expect(birthDate({ meta: {} }, "1990-03-15T02:00")).toBe("1990-03-15");
});

test("every planet has a reading for every point it can reach", () => {
  for (const planet of Object.keys(library.verbs)) {
    for (const point of [...new Set(["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "ASC", "MC", planet])]) {
      for (const kind of ["easy", "hard"]) expect(library.transits[planet][point][kind].length).toBeGreaterThan(60);
      for (const kind of ["easy", "hard"]) expect(library.briefs[planet][point][kind]).toMatch(/^[a-z].*[^.]$/);
      expect(library.points[point]).toBeTruthy();
    }
  }
  for (let h = 1; h <= 12; h++) for (const k of ["year", "Jupiter", "Saturn", "sun", "new", "full", "Mars"]) expect(library.houses[h][k]).toBeTruthy();
});

real("2027 matches the published eclipses and retrogrades", async () => {
  const chart = await calculate({ year: 2027, timeZone: "UTC", born: "1990-03-14", utc: "1990-03-14T08:25", lat: 48.85, lng: 2.35 });
  expect(chart.eclipses.map((e) => [e.date, e.kind, e.body])).toEqual([
    ["2027-02-06", "annular", "solar"], ["2027-02-20", "penumbral", "lunar"], ["2027-07-18", "penumbral", "lunar"], ["2027-08-02", "total", "solar"], ["2027-08-17", "penumbral", "lunar"]]);
  const near = (a, b) => Math.abs(new Date(a) - new Date(b)) <= 86400000;
  const expected = [["Mars", "2027-01-10", "2027-04-01"], ["Mercury", "2027-02-09", "2027-03-03"], ["Mercury", "2027-06-10", "2027-07-04"], ["Mercury", "2027-10-07", "2027-10-28"]];
  expect(chart.retrogrades).toHaveLength(4);
  chart.retrogrades.forEach((r, i) => expect([r.planet, near(r.start, expected[i][1]), near(r.end, expected[i][2])]).toEqual([expected[i][0], true, true]));
  expect(chart.places.Jupiter.map((p) => [p.sign, p.start])).toEqual([["Leo", "2027-01-01"], ["Virgo", "2027-07-26"]]);
  // Whole-sign years of life: 36 is the 1st house again, and the next begins on the birthday.
  expect(chart.profections.map((p) => [p.age, p.house, p.sign, p.start])).toEqual([[36, 1, "Taurus", "2027-01-01"], [37, 2, "Gemini", "2027-03-14"]]);
  const seen = chart.transits.map((t) => [t.planet, t.point, t.aspect].join());
  expect(new Set(seen).size).toBe(seen.length);
});

const report = async (utc, lat, lng) => {
  const person = { timeZone: "Europe/Paris", born: utc.slice(0, 10), utc, lat, lng };
  const [chart, next] = await Promise.all([calculate({ ...person, year: 2027, quick: "2027" }), calculate({ ...person, year: 2028 })]);
  return libraryReport("Ana", chart, 2027, next);
};

test("Chiron, the North Node and Lilith are worded for every point and house", () => {
  const extra = require("../horoscope-seekers");
  for (const body of ["Chiron", "North Node", "Lilith"]) {
    for (let h = 1; h <= 12; h++) expect(extra.places[body][h]).toMatch(/^[a-z].*[^.]$/);
    for (const point of ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "ASC", "MC", body]) for (const kind of ["easy", "hard"]) {
      expect(library.transits[body][point][kind]).toMatch(/^[A-Z].{60,}\.$/);
      expect(library.briefs[body][point][kind]).toMatch(/^[a-z].*[^.]$/);
    }
  }
});

real("Chiron, the North Node and Lilith are where the ephemeris puts them", async () => {
  const chart = await calculate({ year: 2027, timeZone: "UTC", born: "1990-03-14", utc: "1990-03-14T08:25", lat: 48.85, lng: 2.35 });
  expect(chart.places.Chiron.map((p) => p.sign)).toEqual(["Aries", "Taurus"]);
  expect(chart.places.Chiron[1].start).toMatch(/^2027-04-1[345]$/);
  expect(chart.places["North Node"].map((p) => p.sign)).toEqual(["Aquarius"]);
  expect(chart.places.Lilith.map((p) => p.sign)).toEqual(["Capricorn", "Aquarius"]);
  for (const body of ["Chiron", "North Node", "Lilith"]) expect(chart.transits.some((t) => t.planet === body)).toBe(true);
});

const CHARTS = [["1990-03-14T08:25", 48.85, 2.35], ["1946-07-06T11:26", 41.3, -72.9], ["2004-02-29T21:10", -33.9, 151.2], ["1986-11-02T03:40", 64.1, -21.9], ["1971-08-21T16:05", 19.4, -99.1], ["2026-12-31T23:50", 1.3, 103.8]];
real("horoscopes read as clean prose for very different charts", async () => {
  const reports = [];
  for (let i = 0; i < CHARTS.length; i += 2) reports.push(...await Promise.all(CHARTS.slice(i, i + 2).map((c) => report(...c))));
  for (const text of reports) {
    expect(text).not.toMatch(/undefined|NaN|null|\[object|\.\.|\. [a-z]|  |,,| ,|\bMC\b|\bASC\b/);
    expect(text.match(/^## /gm)).toHaveLength(15);
    expect(text).not.toMatch(/(?<!\b([Tt]he|birth) )North Node/);
    expect(text.split("## Your biggest days")[1].split("\n## ")[0].match(/^### /gm).length).toBeGreaterThanOrEqual(4);
    expect(text.match(/^### (January|February|March|April|May|June|July|August|September|October|November|December): /gm)).toHaveLength(12);
    expect(text.split(/\s+/).length).toBeGreaterThan(5000);
    // Wordings take turns, so no longer sentence comes up again and again.
    const counts = text.split(/(?<=[.?!])\s+/).filter((x) => x.length > 60).reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
    expect([...counts].filter(([, n]) => n > 1)).toEqual([]);
  }
  expect(new Set(reports).size).toBe(reports.length);
}, 40000);

real("a horoscope is saved for its owner, who alone can see and delete it", async () => {
  const { app, rows, log } = setup();
  const { status, body } = await post(app);
  expect(status).toBe(200);
  expect(body).toMatchObject({ id: 1, label: "Ana", year: 2027, readingSource: "library" });
  expect(body.openings.length && body.tests.length).toBeTruthy();
  expect(log).toEqual(["begin", "commit"]);
  expect((await request(app).get("/api/horoscopes").set(auth())).body).toMatchObject({ isPlus: true, years: [2027], reports: [{ id: 1, year: 2027 }] });
  expect((await request(app).get("/api/horoscopes").set(auth("u2"))).body.reports).toEqual([]);
  expect((await request(app).delete("/api/horoscopes/1").set(auth("u2"))).status).toBe(404);
  expect((await request(app).delete("/api/horoscopes/1").set(auth())).status).toBe(200);
  expect(rows).toEqual([]);
});

real("the AI version uses the calculated notes and one daily question, and nothing is charged if it fails", async () => {
  const good = setup({ ai: "## Your 2027\n\nHello." });
  expect((await post(good.app, { useAI: true })).body).toMatchObject({ readingSource: "ai", summary: "## Your 2027\n\nHello." });
  expect(good.queries()).toBe(1);
  expect(good.prompts[0]).toContain("Never add, change or estimate a date");
  const bad = setup({ ai: "" });
  expect((await post(bad.app, { useAI: true })).status).toBe(502);
  expect([bad.queries(), bad.rows.length]).toEqual([0, 0]);
  expect((await post(setup({ used: 5 }).app, { useAI: true })).status).toBe(429);
});
