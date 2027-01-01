const express = require("express");
const request = require("supertest");
const fs = require("node:fs");
const path = require("node:path");
const { registerMonthlyHoroscopeRoutes, monthlyReport, monthsOnOffer, texts } = require("../monthly-horoscope");
const { calculate } = require("../horoscope-report");

const installed = fs.existsSync(path.join(__dirname, "../releasing/venv/bin/python"));
const real = installed ? test : test.skip;
const natal = { meta: { date: "1990-03-14 08:25:00 UTC", latitude: 48.85, longitude: 2.35, inputs: { year: 1990, month: 3, day: 14, time: "09:25" } }, houses: { system: "P", ascendant: 50, mc: 290 } };
const auth = { Authorization: "test-token-u1" };

function setup(chart = natal) {
  const app = express(), sql = [];
  registerMonthlyHoroscopeRoutes(app, {
    now: () => new Date("2026-12-31T21:00:00Z"),
    pool: { getConnection: async () => ({ release() {}, query: async (q, p) => { sql.push(q); return p[0] === 7 && p[1] === "u1" ? [{ event_id: 7, label: "Ana", event_data: JSON.stringify(chart) }] : []; } }) },
    supabase: { auth: { getUser: async (t) => ({ data: { user: t === "test-token-u1" ? { id: "u1" } : null } }) } },
  });
  return { sql, get: (query, headers = auth) => request(app).get("/api/horoscopes/month").set(headers).query({ eventId: 7, timeZone: "Europe/Paris", ...query }) };
}
beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));

test("the months on offer follow the reader's calendar", () => {
  const now = new Date("2026-12-31T23:30:00Z");
  expect(monthsOnOffer("UTC", now)).toEqual(["2026-12", "2027-01"]);
  expect(monthsOnOffer("Europe/Paris", now)).toEqual(["2027-01", "2027-02"]);
});

test("every quick planet, and every house, has wording", () => {
  for (const planet of ["Sun", "Mercury", "Venus", "Mars"]) for (const point of ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "ASC", "MC"]) {
    expect(texts.quick[planet][point]).toHaveLength(2);
    for (const t of texts.quick[planet][point]) expect(t).toMatch(/^[a-z].*[^.]$/);
  }
  for (let h = 1; h <= 12; h++) expect(texts.venus[h] && texts.mercury[h]).toBeTruthy();
});

test("only for signed-in people, their own charts, and this month or the next", async () => {
  expect((await setup().get({}, {})).status).toBe(401);
  expect((await setup().get({ eventId: 8 })).status).toBe(404);
  for (const month of ["2027-02", "2026-11", "nonsense"]) expect((await setup().get({ month })).status).toBe(400);
});

test("the added wording covers every house, planet and contact, in whole sentences", () => {
  const more = require("../monthly-interpretations");
  for (let h = 1; h <= 12; h++) for (const part of ["love", "drive", "newMoon", "fullMoon"]) expect(more[part][h]).toMatch(/^[A-Z].*\.$/);
  for (const h of [2, 6, 8, 10]) for (const planet of ["Sun", "Mercury", "Venus", "Mars"]) expect(more.work[h][planet]).toMatch(/^[a-z].*\.$/);
  const all = Object.values(more.tips).flatMap((points) => Object.values(points).flat());
  expect(all).toHaveLength(72);
  expect(new Set(all).size).toBe(72);
  for (const t of all) expect(t).toMatch(/^[A-Z].*\.$/);
});

real("it is free: nobody's Plus status is checked, and nothing is stored or sent to an AI", async () => {
  const { sql, get } = setup();
  const { status, body } = await get({ month: "2027-01" });
  expect(status).toBe(200);
  expect(body).toMatchObject({ label: "Ana", month: "2027-01", title: "January 2027", timeKnown: true });
  expect(sql).toHaveLength(1);
  expect((await get({})).body.title).toBe("December 2026");
});

real("a chart without a birth time still gets one, counted from its Sun sign", async () => {
  const { body } = await setup({ ...natal, houses: undefined, meta: { ...natal.meta, inputs: { ...natal.meta.inputs, time: "12:00" } } }).get({ month: "2027-01" });
  expect(body).toMatchObject({ timeKnown: false, sunSign: "Pisces" });
  expect(body.summary).not.toMatch(/Ascendant|Midheaven|your birth Moon/);
  // For Pisces, the Sun in Capricorn is in the 11th house: friends and future plans.
  expect(body.summary).toMatch(/Friends and future plans take the lead/);
});

const report = async (month, utc, lat, lng, timeKnown) => {
  const person = { timeZone: "Europe/Paris", born: utc.slice(0, 10), utc, lat, lng, timeKnown }, year = Number(month.slice(0, 4));
  return monthlyReport("Ana", ...await Promise.all([calculate({ ...person, year, quick: month }), month, calculate({ ...person, year: year + 1 })]));
};
const part = (text, title) => text.split(`## ${title}\n\n`)[1].split("\n\n## ")[0];

test("every planet and point a big day can have is worded", () => {
  const more = require("../monthly-interpretations");
  const points = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "ASC", "MC", "Uranus", "Neptune", "Pluto"];
  for (const p of points) { expect(more.dayTitle[p]).toHaveLength(2); for (const t of more.dayUse[p]) expect(t).toMatch(/^[A-Z].*\.$/); }
  for (const p of points.filter((x) => !["Moon", "ASC", "MC"].includes(x))) for (const t of more.arrives[p]) expect(t).toMatch(/^[A-Z].*\.$/);
});

real("big days stand out, moons have an end date, and the look ahead crosses into the next year", async () => {
  const [december, january] = await Promise.all(["2026-12", "2027-01"].map((m) => report(m, "1990-03-14T08:25", 48.85, 2.35, true)));
  const days = part(january, "Your biggest days"), best = days.match(/only one date this month, make it (January \d+)\./)[1];
  expect(days).toContain(`### ${best}, a `);
  expect(days.match(/^### /gm)).toHaveLength(3);
  expect(part(january, "The new and full moons")).toMatch(/January 17/);
  expect(part(january, "The new and full moons")).toMatch(/January 27/);
  expect(part(january, "Looking ahead")).toMatch(/Mars stays retrograde until April 1\./);
  expect(part(january, "Looking ahead")).toMatch(/Jupiter, the planet of growth, moves on to .* on July 26\./);
  expect(part(december, "Looking ahead")).toMatch(/Mars will be retrograde from January 10, 2027 to April 1, 2027\./);
});

const CHARTS = [["1990-03-14T08:25", 48.85, 2.35, true], ["1946-07-06T11:26", 41.3, -72.9, true], ["2004-02-29T21:10", -33.9, 151.2, false], ["1986-11-02T03:40", 64.1, -21.9, true]];
real("every month reads as clean prose for different charts", async () => {
  const months = ["2026-12", "2027-01", "2027-02", "2027-06", "2027-08", "2027-10"];
  // Two at a time, so that the other test files running alongside get their share of the processor.
  const jobs = CHARTS.flatMap((chart, i) => months.filter((_, m) => (m + i) % 2 === 0 || m < 2).map((month) => [month, chart])), texts = [];
  while (jobs.length) texts.push(...await Promise.all(jobs.splice(0, 2).map(async ([month, chart]) => [month, await report(month, ...chart)])));
  expect(texts).toHaveLength(16);
  for (const [, text] of texts) {
    expect(text).not.toMatch(/undefined|NaN|null|\[object|\.\.|\. [a-z]|  |,,| ,|\bMC\b|\bASC\b/);
    expect(text.match(/^## /gm)).toHaveLength(13);
    expect(text).not.toMatch(/(?<!\b([Tt]he|birth) )North Node/);
    expect(text.match(/^### \w+ \d+ to \d+$/gm)).toHaveLength(4);
    expect(text.split(/\s+/).length).toBeGreaterThan(800);
    const counts = text.split(/(?<=[.?!])\s+/).filter((x) => x.length > 60).reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
    expect([...counts].filter(([, n]) => n > 1)).toEqual([]);
  }
}, 40000);
