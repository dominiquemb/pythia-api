/**
 * Comparisons (synastry): houses are used only when a birth time is known, each chart's own
 * house system is used and named, and overlay interpretations include the planet's and the house's sign.
 */
const request = require("supertest");
const { app } = require("../server");
const { _test: { synastryAspects, wheelSnapshot, bigThree, buildSynastryPrompt } } = require("../synastry");

const USER = "user-1";
const auth = { Authorization: "test-token-" + USER };

async function chart(label, body) {
  const res = await request(app).post("/api/natal-chart").set(auth)
    .send({ userId: USER, label, year: 1986, month: 5, day: 14, time: "09:20", location: "London, UK", ...body });
  expect(res.status).toBe(201);
  return res.body.event_id;
}

async function compare(a, b, relationship = "romantic") {
  const res = await request(app).post("/api/synastry").set(auth)
    .send({ a: { type: "event", id: a }, b: { type: "event", id: b }, relationship, useAI: false });
  expect(res.status).toBe(200);
  return res.body;
}

const section = (summary) => summary.slice(summary.indexOf("## House overlays"));
const overlayLines = (summary, heading) => {
  const lines = section(summary).split("\n");
  const start = lines.findIndex((l) => l.startsWith("### ") && l.includes(heading));
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith("### "));
  return (end < 0 ? rest : rest.slice(0, end)).filter((l) => l.startsWith("- "));
};

describe("library comparison readings", () => {
  test("both birth times known: overlays both ways, named by house system, with signs", async () => {
    const a = await chart("Ana", {});
    const b = await chart("Ben", { year: 1990, month: 7, day: 21, time: "06:45", location: "Paris, France", houseSystem: "W" });
    const reading = await compare(a, b);

    expect(reading.summary).toContain("## House overlays");
    const anaInBen = overlayLines(reading.summary, "Ana’s planets in Ben’s houses (Whole Sign)");
    const benInAna = overlayLines(reading.summary, "Ben’s planets in Ana’s houses (Placidus)");
    expect(anaInBen.length).toBeGreaterThanOrEqual(11);
    expect(benInAna.length).toBeGreaterThanOrEqual(11);

    const signs = "Aries|Taurus|Gemini|Cancer|Leo|Virgo|Libra|Scorpio|Sagittarius|Capricorn|Aquarius|Pisces";
    for (const line of [...anaInBen, ...benInAna]) {
      // The planet's sign...
      expect(line).toMatch(new RegExp(`’s [A-Z][a-z]+( Node)? in (${signs}) \\(`));
      // ...and the sign of the house it falls in.
      expect(line).toMatch(new RegExp(`begins in (${signs})|’s (${signs}) \\d+\\w\\w house|the (${signs}) cusp`));
      expect(line).toMatch(/\b(1[0-2]|[1-9])(st|nd|rd|th) house\b/);
      expect(line).not.toContain("{"); // no unfilled template fields
    }
  });

  test("Ascendant contacts count only for charts with a known birth time", async () => {
    const a = await chart("Ana", {});
    const b = await chart("Ben", { time: "09:10" });
    const noon = await chart("Noon", { time: "12:00" });
    const mentionsAscendant = (r, side) => r.aspects.some((x) => x[side] === "Ascendant");

    const timed = await compare(a, b);
    expect(mentionsAscendant(timed, "a") || mentionsAscendant(timed, "b")).toBe(true);

    const withNoon = await compare(a, noon);
    expect(mentionsAscendant(withNoon, "b")).toBe(false);
  });

  test("a 12:00 chart: its houses, Ascendant and Moon are left out, and the reading says why", async () => {
    const a = await chart("Ana", {});
    const noon = await chart("Noon", { time: "12:00" });
    const { summary } = await compare(a, noon);

    expect(section(summary)).toContain("Noon’s birth time isn’t known");
    expect(overlayLines(summary, "Ana’s planets in Noon’s houses")).toEqual([]);
    const noonInAna = overlayLines(summary, "Noon’s planets in Ana’s houses");
    expect(noonInAna.length).toBeGreaterThan(0);
    expect(noonInAna.some((l) => l.includes("Noon’s Moon"))).toBe(false);
    expect(section(summary)).toContain("Noon’s Moon is left out");
  });

  test("two 12:00 charts: no overlays at all", async () => {
    const a = await chart("Ana", { time: "12:00" });
    const b = await chart("Ben", { time: "12:00", year: 1991 });
    const { summary } = await compare(a, b);
    expect(section(summary).split("\n").filter((l) => l.startsWith("- "))).toEqual([]);
    expect(summary).toContain("Ana’s birth time isn’t known");
    expect(summary).toContain("Ben’s birth time isn’t known");
  });

  test("the reading is saved", async () => {
    const a = await chart("Ana", {});
    const b = await chart("Ben", { time: "09:10" });
    const reading = await compare(a, b);
    const saved = fakeDb.summaries.get(reading.id);
    expect(saved.summary).toBe(reading.summary);
    expect(JSON.parse(saved.pros_cons).readingSource).toBe("library");
  });

  test("rejects comparing a chart with itself", async () => {
    const a = await chart("Ana", {});
    const res = await request(app).post("/api/synastry").set(auth)
      .send({ a: { type: "event", id: a }, b: { type: "event", id: a }, useAI: false });
    expect(res.status).toBe(400);
  });
});

describe("comparison helpers", () => {
  const load = (id) => fakeDb.events.get(id).event_data;

  test("Rising sign comes from the Ascendant, and is hidden for 12:00 charts", async () => {
    const timed = load(await chart("Ana", {}));
    const noon = load(await chart("Noon", { time: "12:00" }));
    expect(bigThree(timed).rising).toMatch(/^[A-Z][a-z]+$/);
    expect(bigThree(noon).rising).toBeNull();
  });

  test("shared links' wheel gets houses only for known birth times, with system and Ascendant", async () => {
    const timed = load(await chart("Ana", { houseSystem: "W" }));
    const noon = load(await chart("Noon", { time: "12:00" }));
    const snap = wheelSnapshot(timed);
    expect(snap.houses).toEqual({ cusps: timed.houses.cusps, ascendant: timed.houses.ascendant, system: "W" });
    expect(wheelSnapshot(noon).houses).toBeNull();
    // No birth date, time or place in a public snapshot.
    expect(JSON.stringify(snap)).not.toMatch(/1986|09:20|London/);
  });

  test("the AI prompt lists overlays with signs and tells the model to ignore a 12:00 chart's houses", async () => {
    const chartA = load(await chart("Ana", {}));
    const chartB = load(await chart("Noon", { time: "12:00" }));
    const prompt = buildSynastryPrompt({ labelA: "Ana", labelB: "Noon", chartA, chartB, aspects: synastryAspects(chartA, chartB), relationship: "general" });
    expect(prompt).toMatch(/Noon's Sun \(\w+\) in Ana's house \d+ \(cusp in \w+\)/);
    expect(prompt).toContain("Noon's birth time is unknown, so Ana's planets can't be placed in Noon's houses.");
    expect(prompt).toContain("House system: Placidus");
    expect(prompt).toContain("saved at the 12:00 default): ignore houses and the Ascendant for this chart.");
  });
});
