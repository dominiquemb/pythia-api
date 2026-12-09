/**
 * House helpers used by comparisons: which charts have a usable birth time,
 * which house a planet falls in, and where each person's planets land in the other's houses.
 */
const { hasKnownTime, chartHouses, houseOf, houseOverlays, signOf } = require("../synastry-houses");

const placidusCusps = [7.26, 44.77, 71.58, 94.33, 117.2, 146.1, 187.26, 224.77, 251.58, 274.33, 297.2, 326.1];
const chart = (time, houses = { system: "P", cusps: placidusCusps, ascendant: placidusCusps[0], mc: placidusCusps[9] }) => ({
  meta: { inputs: { time } },
  houses,
  positions: { Sun: { longitude: 343.17 }, Moon: { longitude: 120.5 }, Venus: { longitude: 10 } },
});

describe("birth times", () => {
  test.each([["13:34", true], ["00:05", true], ["12:01", true], ["12:00", false], ["12:00:00", false], ["", false], [undefined, false]])(
    "time %p counts as known: %p", (time, known) => expect(hasKnownTime(chart(time))).toBe(known));

  test("charts at the 12:00 default have no houses", () => {
    expect(chartHouses(chart("12:00"))).toBeNull();
    expect(chartHouses(chart("13:34"))).not.toBeNull();
  });
});

describe("houseOf", () => {
  test("finds the house, including the one that wraps past 0° Aries", () => {
    expect(houseOf(10, placidusCusps)).toBe(1);
    expect(houseOf(50, placidusCusps)).toBe(2);
    expect(houseOf(330, placidusCusps)).toBe(12);
    expect(houseOf(3, placidusCusps)).toBe(12); // before the 1st cusp at 7.26°
    expect(houseOf(7.26, placidusCusps)).toBe(1);
  });
});

describe("Whole Sign", () => {
  const wholeSign = { system: "W", cusps: [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330], mc: 275 };

  test("uses the saved Ascendant, never the start of the rising sign", () => {
    expect(chartHouses(chart("13:34", { ...wholeSign, ascendant: 17.5 })).ascendant).toBe(17.5);
  });

  test("leaves the Ascendant out when an old Whole Sign chart has none saved", () => {
    expect(chartHouses(chart("13:34", wholeSign)).ascendant).toBeNull();
  });

  test("an old Placidus chart without a saved Ascendant uses the 1st cusp, which is the Ascendant", () => {
    const { ascendant, ...noAscendant } = chart("13:34").houses;
    expect(chartHouses(chart("13:34", noAscendant)).ascendant).toBe(placidusCusps[0]);
  });
});

describe("houseOverlays", () => {
  test("places each person's planets in the other's houses, with both signs", () => {
    const { aInB, bInA } = houseOverlays(chart("13:34"), chart("09:00"));
    expect(aInB.find((o) => o.planet === "Sun")).toEqual({ planet: "Sun", house: 12, planetSign: "Pisces", houseSign: "Aquarius" });
    expect(bInA).toHaveLength(3);
  });

  test("skips the direction into a 12:00 chart's houses", () => {
    const { aInB, bInA } = houseOverlays(chart("13:34"), chart("12:00"));
    expect(aInB).toBeNull();
    expect(bInA).not.toBeNull();
  });

  test("leaves out the Moon of a chart whose birth time is unknown", () => {
    const { bInA } = houseOverlays(chart("13:34"), chart("12:00"));
    expect(bInA.map((o) => o.planet)).toEqual(["Sun", "Venus"]);
  });

  test("signOf", () => {
    expect([signOf(0), signOf(29.99), signOf(30), signOf(359), signOf(-1)]).toEqual(["Aries", "Aries", "Taurus", "Pisces", "Pisces"]);
  });
});
