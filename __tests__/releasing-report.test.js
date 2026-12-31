const express = require("express");
const request = require("supertest");
const fs = require("node:fs");
const path = require("node:path");
const { registerReleasingRoutes, readRange, readSign } = require("../releasing-report");

const installed = fs.existsSync(path.join(__dirname, "../releasing/venv/bin/python"));
const real = installed ? test : test.skip;
const SIGN = (sign) => ({ sign });
const bush = {
  meta: { date: "1946-07-06 11:26:00 UTC", latitude: 41.3083, longitude: -72.9279, inputs: { time: "07:26" } },
  houses: { system: "P", ascendant: 127, mc: 23, cusps: [127, 150, 177, 210, 243, 276, 307, 330, 357, 30, 63, 96] },
  positions: { Sun: SIGN("Cancer"), Moon: SIGN("Libra"), Mercury: SIGN("Leo"), Venus: SIGN("Leo"), Mars: SIGN("Virgo"), Jupiter: SIGN("Libra"), Saturn: SIGN("Cancer") },
};
const auth = (u = "u1") => ({ Authorization: "test-token-" + u });

function setup({ plus = true, chart = bush, ai, used = 0 } = {}) {
  const rows = [], log = [];
  let queries = used;
  const conn = {
    release() {}, beginTransaction: async () => log.push("begin"), commit: async () => log.push("commit"), rollback: async () => log.push("rollback"),
    query: async (sql, p) => {
      if (sql.includes("FROM plus_members")) return plus && p[0] === "u1" ? [{ 1: 1 }] : [];
      if (sql.includes("FROM astro_event_data")) return p[0] === 7 && p[1] === "u1" ? [{ event_id: 7, label: "George", event_data: JSON.stringify(chart) }] : [];
      if (sql.startsWith("INSERT INTO releasing_reports")) { rows.push({ id: rows.length + 1, user_id: p[0], event_id: p[1], label: p[2], date_from: p[3], date_to: p[4], focus: p[5], report: p[6], created_at: new Date() }); return { insertId: rows.length }; }
      if (sql.startsWith("SELECT id, event_id")) return rows.filter((r) => r.user_id === p[0]);
      if (sql.startsWith("DELETE")) { const i = rows.findIndex((r) => r.id === p[0] && r.user_id === p[1]); if (i >= 0) rows.splice(i, 1); return { affectedRows: i >= 0 ? 1 : 0 }; }
      if (sql.startsWith("SELECT queries_today")) return [{ queries_today: queries }];
      if (sql.includes("user_query_stats")) { if (sql.trim().startsWith("UPDATE")) queries++; return { affectedRows: 1 }; }
      throw new Error("unexpected SQL " + sql);
    },
  };
  const prompts = [];
  const app = express();
  app.use(express.json());
  registerReleasingRoutes(app, {
    pool: { getConnection: async () => conn }, dailyQueryLimit: 5, getVertexGenerateContentUrl: () => "https://ai.test",
    getVertexClient: async () => ({ request: async (o) => { prompts.push(JSON.stringify(o)); return { data: { candidates: [{ finishReason: "STOP", content: { parts: [{ text: ai }] } }] } }; } }),
    supabase: { auth: { getUser: async (t) => { const m = /^test-token-(.+)$/.exec(t); return { data: { user: m ? { id: m[1] } : null } }; } } },
  });
  return { app, rows, log, prompts, queries: () => queries };
}
const post = (app, body, u) => request(app).post("/api/releasing").set(auth(u)).send({ eventId: 7, from: "2015-01-01", to: "2017-12-31", ...body });

beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));

test("only members can make reports, only from their own charts, and only signed in", async () => {
  expect((await request(setup().app).post("/api/releasing").send({})).status).toBe(401);
  const locked = await post(setup({ plus: false }).app);
  expect([locked.status, locked.body.plusRequired]).toEqual([403, true]);
  expect((await post(setup().app, { eventId: 8 })).status).toBe(404);
});

test("a chart without a birth time is refused with the reason", async () => {
  const chart = { ...bush, meta: { ...bush.meta, inputs: { time: "12:00" } } };
  const res = await post(setup({ chart }).app);
  expect(res.status).toBe(422);
  expect(res.body.error).toMatch(/exact birth time/);
});

test("ranges: bad ones are refused, long ones are kept within the life", () => {
  for (const r of [{}, { from: "2020-02-30", to: "2021-01-01" }, { from: "2021-01-01", to: "2020-01-01" }, { from: "1900-01-01", to: "1940-01-01" }, { from: "2090-01-01", to: "2099-01-01" }]) expect(() => readRange(r, "1946-07-06")).toThrow();
  expect(readRange({ from: "1900-01-01", to: "2200-01-01" }, "1946-07-06")).toEqual({ from: "1946-07-06", to: "2045-07-05" });
});

real("a short range gives exact, personal, detailed text and is saved", async () => {
  const { app, rows } = setup();
  const { status, body } = await post(app);
  expect(status).toBe(200);
  expect(body.summary).toMatch(/### The long chapter: your image and sense of self\n\nThis is a Leo chapter, running from October 1, 1998 to June 23, 2017/);
  expect(body.summary).toMatch(/Leo is the 1st house/);
  expect(body.summary).toMatch(/### Partners and one-to-one relationships: January 30, 2016 to [^]*?loosing of the bond/);
  expect(body.lots.Spirit.l3.length).toBeGreaterThan(5);
  expect(body.lots.Spirit.l3.every((p) => p.end > "2015-01-01" && p.start < "2017-12-31")).toBe(true);
  expect(body.keyDates).toContainEqual({ lot: "Spirit", level: 1, sign: "Leo", start: "1998-10-01", end: "2017-06-23", kind: "peak", note: "You and your identity" });
  expect(body.keyDates).toContainEqual(expect.objectContaining({ lot: "Spirit", level: 1, sign: "Virgo", start: "2017-06-23", kind: "chapter" }));
  expect(body.summary).not.toMatch(/undefined|NaN|null|\ba (Aries|Aquarius)|, Sun,|bond of the bond/);
  expect(body.summary).toMatch(/## Overview[^]*## Work and direction[^]*A few weeks at a time[^]*## Body, money and circumstances[^]*## When both sides are busy[^]*## What to try/);
  expect(body.lots.Spirit.l3.every((p) => /\.$/.test(p.note))).toBe(true);
  // Reads as prose, like the synastry reports: no labelled fragments, technical lines or coded levels.
  expect(body.summary).not.toMatch(/In astrology terms|\*\*(The mood|Try this|Watch out for|Last time)|\bL[123]\b|\(L|\.\.|\. [a-z]/);
  // Wordings take turns, so no sentence comes up again and again.
  const sentences = body.summary.split(/(?<=[.?!])\s+/).filter((x) => x.length > 60);
  const counts = sentences.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
  expect([...counts].filter(([, n]) => n > 2)).toEqual([]);
  expect(rows).toHaveLength(1);
  const list = await request(app).get("/api/releasing").set(auth());
  expect(list.body.reports[0]).toMatchObject({ id: 1, label: "George", from: "2015-01-01", to: "2017-12-31", readingSource: "library" });
  expect((await request(app).get("/api/releasing").set(auth("u2"))).body.reports).toEqual([]);
  expect((await request(app).delete("/api/releasing/1").set(auth("u2"))).status).toBe(404);
  expect((await request(app).delete("/api/releasing/1").set(auth())).status).toBe(200);
}, 30000);

real("the next loosing of the bond is included even when it falls after the range", async () => {
  // Spirit's Virgo chapter began on June 23, 2017, so its bond loosens about 17 years later.
  const { body } = await post(setup().app, { from: "2024-03-01", to: "2025-03-01" });
  const section = body.summary.split("## The next loosing of the bond")[1].split("## What to try")[0];
  const date = /In your work and direction, the next big one comes on \*\*\w+ \d+, (\d{4})\*\*, when you are \d+, about \d+ years after this reading ends/.exec(section);
  expect(Number(date[1])).toBe(2034);
  expect(section).toMatch(/Instead of coming back round to Virgo, where the chapter began, the story jumps across to Pisces/);
  expect(section).toMatch(/In your body, money and circumstances, /);
  expect(section).not.toMatch(/undefined|NaN|null/);
}, 30000);

real("a whole life leaves out the shortest periods; one lot can be chosen", async () => {
  const { body } = await post(setup().app, { from: "1946-07-06", to: "2045-01-01", focus: "fortune" });
  expect(Object.keys(body.lots)).toEqual(["Fortune"]);
  expect(body.lots.Fortune.l3).toEqual([]);
  expect(body.lots.Fortune.l2.length).toBeGreaterThan(40);
  expect(body.summary.length).toBeLessThan(60000);
}, 30000);

real("AI reports get the calculated facts, use one question, and respect the limit", async () => {
  const a = setup({ ai: "## Your story\nText." });
  const { body } = await post(a.app, { useAI: true });
  expect(body).toMatchObject({ summary: "## Your story\nText.", readingSource: "ai" });
  expect(a.prompts[0]).toMatch(/October 1, 1998 to June 23, 2017/);
  expect(a.queries()).toBe(1);
  const b = setup({ ai: "x", used: 5 });
  expect((await post(b.app, { useAI: true })).status).toBe(429);
  expect(b.prompts).toHaveLength(0);
  const c = setup({ ai: "" });
  expect((await post(c.app, { useAI: true })).status).toBe(502);
  expect([c.queries(), c.rows.length]).toEqual([0, 0]);
}, 30000);

test("a sign is weighed by its ruler, the planets in it and those that aspect it", () => {
  const ctx = { ascSign: "Leo", sect: "day", positions: { Jupiter: SIGN("Pisces"), Venus: SIGN("Cancer"), Mars: { sign: "Libra", speed: -0.1 }, Saturn: SIGN("Cancer") } };
  expect(readSign("Pisces", ctx)).toMatchObject({ house: 8, ruler: "Jupiter", strength: "strong", present: ["Jupiter"], tone: "easier", aspects: ["Venus trine"] });
  expect(readSign("Aries", ctx)).toMatchObject({ ruler: "Mars", rulerSign: "Libra", rulerHouse: 3, strength: "weak", retrograde: true, tone: "demanding" });
});
