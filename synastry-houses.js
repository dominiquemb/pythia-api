// Houses for chart comparisons. Houses depend on the exact birth time, so they are used only
// when a chart has a real time: charts saved at 12:00 (the "unknown time, use noon" default)
// are treated as having no houses or Ascendant.

const OVERLAY_POINTS = [
  "Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn",
  "Uranus", "Neptune", "Pluto", "North Node", "Chiron",
];

function birthTime(chart) {
  const time = chart?.meta?.inputs?.time;
  return typeof time === "string" ? time.trim() : "";
}

// True when the chart has a birth time we can trust for houses.
function hasKnownTime(chart) {
  const time = birthTime(chart);
  if (!time) return false;
  return !/^12:00(:00)?$/.test(time);
}

// The chart's house cusps and angles, or null when its birth time is unknown.
function chartHouses(chart) {
  const cusps = chart?.houses?.cusps;
  if (!hasKnownTime(chart) || !Array.isArray(cusps) || cusps.length < 12 || !cusps.slice(0, 12).every(Number.isFinite)) return null;
  const twelve = cusps.slice(0, 12);
  // In Whole Sign houses the 1st cusp is the start of the rising sign, not the Ascendant itself,
  // so it can stand in for the Ascendant only in systems where the 1st cusp is the Ascendant.
  const cuspIsAscendant = chart.houses.system !== "W";
  const ascendant = Number.isFinite(chart.houses.ascendant) ? chart.houses.ascendant : cuspIsAscendant ? twelve[0] : null;
  const mc = Number.isFinite(chart.houses.mc) ? chart.houses.mc : cuspIsAscendant ? twelve[9] : null;
  return { cusps: twelve, ascendant, mc, system: chart.houses.system || null };
}

const norm = (deg) => ((deg % 360) + 360) % 360;

const SIGNS = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
const signOf = (deg) => SIGNS[Math.floor(norm(deg) / 30)];

// Which house (1–12) a longitude falls in, given 12 cusps.
function houseOf(longitude, cusps) {
  const lon = norm(longitude);
  for (let i = 0; i < 12; i++) {
    const start = norm(cusps[i]);
    const end = norm(cusps[(i + 1) % 12]);
    const span = norm(end - start);
    if (norm(lon - start) < span) return i + 1;
  }
  return 1;
}

// Where one person's planets fall in the other person's houses, both ways.
// A direction is included only when the house owner's birth time is known. The Moon moves about
// 13° a day, so it is left out when its own chart's birth time is unknown.
function houseOverlays(chartA, chartB) {
  const one = (planetsChart, housesChart) => {
    const houses = chartHouses(housesChart);
    if (!houses) return null;
    const positions = planetsChart?.positions || {};
    const timed = hasKnownTime(planetsChart);
    return OVERLAY_POINTS
      .filter((name) => Number.isFinite(positions[name]?.longitude) && (timed || name !== "Moon"))
      .map((name) => {
        const house = houseOf(positions[name].longitude, houses.cusps);
        // The planet's own sign, and the sign on the cusp where that house begins.
        return { planet: name, house, planetSign: signOf(positions[name].longitude), houseSign: signOf(houses.cusps[house - 1]) };
      });
  };
  return { aInB: one(chartA, chartB), bInA: one(chartB, chartA) };
}

module.exports = { SIGNS, signOf, OVERLAY_POINTS, hasKnownTime, chartHouses, houseOf, houseOverlays };
