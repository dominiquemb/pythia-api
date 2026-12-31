const express = require("express");
const request = require("supertest");
const fs = require("node:fs");
const path = require("node:path");
const { registerHoroscopeCalendarRoutes, calendarOf } = require("../horoscope-calendar");
const { calculate } = require("../horoscope-report");

const installed = fs.existsSync(path.join(__dirname, "../releasing/venv/bin/python"));
const real = installed ? test : test.skip;
const natal = { meta: { date: "1990-03-14 08:25:00 UTC", latitude: 48.85, longitude: 2.35, inputs: { year: 1990, month: 3, day: 14, time: "09:25" } }, houses: { system: "P", ascendant: 50, mc: 290 } };
const person = { timeZone: "Europe/Paris", born: "1990-03-14", utc: "1990-03-14T08:25", lat: 48.85, lng: 2.35, year: 2027 };

function setup({ plus = true, saved = false } = {}) {
  const app = express();
  registerHoroscopeCalendarRoutes(app, {
    pool: { getConnection: async () => ({ release() {}, query: async (q, p) => {
      if (q.includes("FROM plus_members")) return plus ? [{ 1: 1 }] : [];
      if (q.includes("FROM horoscope_reports")) return saved && p[1] === 7 ? [{ id: 1 }] : [];
      return p[0] === 7 && p[1] === "u1" ? [{ event_id: 7, label: "Ana", event_data: JSON.stringify(natal) }] : [];
    } }) },
    supabase: { auth: { getUser: async (t) => ({ data: { user: t === "test-token-u1" ? { id: "u1" } : null } }) } },
  });
  return (query = {}, headers = { Authorization: "test-token-u1" }) => request(app).get("/api/horoscopes/calendar").set(headers).query({ eventId: 7, year: 2027, timeZone: "Europe/Paris", ...query });
}
beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));

test("the year's calendar is for members, for their own charts and the years on offer", async () => {
  expect((await setup()({}, {})).status).toBe(401);
  expect((await setup({ plus: false })()).body.plusRequired).toBe(true);
  expect((await setup()({ eventId: 8 })).status).toBe(404);
  expect((await setup()({ year: 2031 })).status).toBe(400);
});

real("someone whose Plus ended keeps the calendar of a horoscope they already have", async () => {
  const res = await setup({ plus: false, saved: true })();
  expect(res.status).toBe(200);
  expect(res.body.period).toBe("2027");
  for (let m = 1; m <= 12; m++) expect(res.body.events.some((e) => e.date.startsWith(`2027-${String(m).padStart(2, "0")}`))).toBe(true);
});

real("the calendar has every kind of event, on the right day, in clean words", async () => {
  const { events, spans } = calendarOf(await calculate({ ...person, quick: "2027" }), "2027");
  const on = (date) => events.filter((e) => e.date === date).map((e) => e.title);
  expect(on("2027-08-02")[0]).toBe("Total solar eclipse in Leo");
  expect(on("2027-01-10")).toContain("Mars turns retrograde");
  expect(on("2027-03-14")).toContain("Your birthday");
  expect(on("2027-07-26")).toContain("Jupiter enters Virgo");
  expect(on("2027-06-23")).toContain("Saturn opposition your birth Moon");
  expect(new Set(events.map((e) => e.kind))).toEqual(new Set(["easy", "hard", "moon", "sky"]));
  expect(spans).toContainEqual({ start: "2027-06-11", end: "2027-07-08", kind: "hard", title: "Saturn opposition your birth Moon", text: expect.any(String) });
  for (const e of [...events, ...spans]) expect(e.title + " " + e.text).not.toMatch(/undefined|NaN|null|\.\.|\bASC\b|\bMC\b/);
  for (const e of events) expect(e.text).toMatch(/^[A-Z].*\.$/);
  expect(new Set(events.map((e) => e.date + e.title)).size).toBe(events.length);
});

real("a month's calendar matches the same days of the year's", async () => {
  const [year, month] = await Promise.all([calculate({ ...person, quick: "2027" }), calculate({ ...person, quick: "2027-06" })]);
  expect(calendarOf(month, "2027-06").events).toEqual(calendarOf(year, "2027").events.filter((e) => e.date.startsWith("2027-06")));
});
