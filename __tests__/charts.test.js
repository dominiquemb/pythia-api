/**
 * Saving charts: the chosen house system and the Ascendant must be kept.
 *
 * Regressions covered:
 * - Charts were always calculated in Placidus, whatever system was picked, because the
 *   system was passed where calculateChart expects its "include houses" flag.
 * - The Ascendant was never saved (swisseph returns it as `ascendant`, not `asc`).
 * - Editing a chart reset its house system to Placidus.
 * - Every API restart recalculated and rewrote every saved chart.
 */
const request = require("supertest");
const { app, onServerStarted } = require("../server");
const { houseOf } = require("../synastry-houses");

const USER = "user-1";
const auth = { Authorization: "test-token-" + USER };
const birth = { userId: USER, label: "Test", year: 1986, month: 5, day: 14, time: "09:20", location: "London, UK" };
const norm = (d) => ((d % 360) + 360) % 360;
const signIndex = (d) => Math.floor(norm(d) / 30);

async function createChart(body) {
  const res = await request(app).post("/api/natal-chart").set(auth).send({ ...birth, ...body });
  expect(res.status).toBe(201);
  return { res, saved: fakeDb.events.get(res.body.event_id).event_data };
}

describe("creating a chart", () => {
  test("defaults to Placidus and saves the Ascendant", async () => {
    const { saved } = await createChart({});
    expect(saved.houses.system).toBe("P");
    expect(saved.meta.inputs.houseSystem).toBe("P");
    expect(saved.houses.cusps).toHaveLength(12);
    expect(Number.isFinite(saved.houses.ascendant)).toBe(true);
    // In Placidus the 1st house cusp is the Ascendant.
    expect(saved.houses.ascendant).toBeCloseTo(saved.houses.cusps[0], 6);
  });

  test("saves Whole Sign when it is chosen", async () => {
    const { saved } = await createChart({ houseSystem: "W" });
    expect(saved.houses.system).toBe("W");
    expect(saved.meta.inputs.houseSystem).toBe("W");
    // Whole Sign houses start at 0° of each sign, beginning with the rising sign.
    for (const cusp of saved.houses.cusps) expect(norm(cusp) % 30).toBeCloseTo(0, 6);
    expect(signIndex(saved.houses.cusps[0])).toBe(signIndex(saved.houses.ascendant));
    // The real Ascendant is kept, not the start of its sign.
    expect(norm(saved.houses.ascendant) % 30).toBeGreaterThan(0);
  });

  test("saves Equal houses when they are chosen", async () => {
    const { saved } = await createChart({ houseSystem: "E" });
    expect(saved.houses.system).toBe("E");
    saved.houses.cusps.forEach((cusp, i) => expect(norm(cusp - saved.houses.ascendant - 30 * i)).toBeCloseTo(0, 6));
  });

  test("Placidus and Whole Sign give different houses for the same birth", async () => {
    const placidus = (await createChart({})).saved;
    const wholeSign = (await createChart({ houseSystem: "W" })).saved;
    expect(placidus.houses.cusps).not.toEqual(wholeSign.houses.cusps);
    expect(placidus.positions.Sun.longitude).toBeCloseTo(wholeSign.positions.Sun.longitude, 9);
  });

  test("each planet's saved house matches the saved cusps", async () => {
    for (const houseSystem of ["P", "W", "E"]) {
      const { saved } = await createChart({ houseSystem });
      for (const [name, p] of Object.entries(saved.positions)) {
        expect([name, p.house]).toEqual([name, houseOf(p.longitude, saved.houses.cusps)]);
      }
    }
  });

  test("uses the birth time, converted from the place's time zone", async () => {
    const { saved } = await createChart({ time: "09:20" });
    expect(saved.meta.inputs.time).toBe("09:20");
    expect(saved.meta.date).toBe("1986-05-14 08:20:00 UTC"); // London is on BST (UTC+1) in May
    const later = (await createChart({ time: "15:20" })).saved;
    expect(later.houses.ascendant).not.toBeCloseTo(saved.houses.ascendant, 1);
  });

  test("requires a signed-in user", async () => {
    const res = await request(app).post("/api/natal-chart").send(birth);
    expect(res.status).toBe(400);
    expect(fakeDb.events.size).toBe(0);
  });
});

describe("editing a chart", () => {
  const edit = (id, body) => request(app).put("/api/astro-event/" + id).set(auth).send({ userId: USER, ...body });

  test("keeps Whole Sign when the edit doesn't mention the house system", async () => {
    const { res } = await createChart({ houseSystem: "W" });
    const updated = await edit(res.body.event_id, { time: "08:15" });
    expect(updated.status).toBe(200);
    const saved = fakeDb.events.get(res.body.event_id).event_data;
    expect(saved.houses.system).toBe("W");
    expect(saved.meta.inputs.time).toBe("08:15");
    for (const cusp of saved.houses.cusps) expect(norm(cusp) % 30).toBeCloseTo(0, 6);
  });

  test("switches house system when a new one is chosen", async () => {
    const { res } = await createChart({});
    await edit(res.body.event_id, { houseSystem: "W" });
    expect(fakeDb.events.get(res.body.event_id).event_data.houses.system).toBe("W");
    await edit(res.body.event_id, { houseSystem: "E" });
    expect(fakeDb.events.get(res.body.event_id).event_data.houses.system).toBe("E");
  });

  test("keeps the house system of charts saved before it was recorded in the inputs", async () => {
    const { res } = await createChart({ houseSystem: "W" });
    delete fakeDb.events.get(res.body.event_id).event_data.meta.inputs.houseSystem;
    await edit(res.body.event_id, { label: "Renamed" });
    expect(fakeDb.events.get(res.body.event_id).event_data.houses.system).toBe("W");
  });

  test("can't edit someone else's chart", async () => {
    const { res } = await createChart({});
    const other = await request(app).put("/api/astro-event/" + res.body.event_id)
      .set({ Authorization: "test-token-someone-else" }).send({ userId: USER, time: "01:00" });
    expect(other.status).toBe(403);
    expect(fakeDb.events.get(res.body.event_id).event_data.meta.inputs.time).toBe("09:20");
  });
});

describe("server start-up", () => {
  afterEach(() => { delete process.env.RECALCULATE_CHARTS_ON_STARTUP; });

  test("does not touch saved charts by default", async () => {
    await createChart({ houseSystem: "W" });
    fakeDb.log.length = 0;
    await onServerStarted();
    expect(fakeDb.log.filter((q) => q.includes("astro_event_data"))).toEqual([]);
  });

  test("when recalculation is switched on, each chart keeps its house system and birth time", async () => {
    const { res } = await createChart({ houseSystem: "W", time: "22:10" });
    const id = res.body.event_id;
    fakeDb.events.get(id).event_data.houses.ascendant = undefined; // an old chart without an Ascendant
    process.env.RECALCULATE_CHARTS_ON_STARTUP = "true";
    await onServerStarted();
    const saved = fakeDb.events.get(id).event_data;
    expect(saved.houses.system).toBe("W");
    expect(saved.meta.inputs.time).toBe("22:10");
    expect(Number.isFinite(saved.houses.ascendant)).toBe(true);
  });
});
