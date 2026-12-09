/**
 * Meet is 18+: the age comes from the birth date on the person's own chart (made-up dates only).
 */
const { isAdultChart, chartBirthDate } = require("../synastry");

const NOW = new Date("2026-12-09T12:00:00Z");
const chart = (year, month, day) => ({ meta: { inputs: { year, month, day, time: "12:00", location: "Nowhere" } } });

test("18 or older can use Meet", () => {
  expect(isAdultChart(chart(1990, 3, 4), NOW)).toBe(true);
  expect(isAdultChart(chart(2008, 12, 9), NOW)).toBe(true); // 18th birthday today
});

test("under 18 can't", () => {
  expect(isAdultChart(chart(2008, 12, 10), NOW)).toBe(false); // 18 tomorrow
  expect(isAdultChart(chart(2015, 1, 1), NOW)).toBe(false);
});

test("an unknown birth date counts as not 18+", () => {
  expect(isAdultChart(null, NOW)).toBe(false);
  expect(isAdultChart({}, NOW)).toBe(false);
  expect(isAdultChart({ meta: { inputs: { year: 1990 } } }, NOW)).toBe(false);
});

test("old charts store the date as meta.date", () => {
  expect(chartBirthDate({ meta: { date: "1985-07-21 08:15:00 UTC" } })).toEqual({ year: 1985, month: 7, day: 21 });
  expect(isAdultChart({ meta: { date: "2012-07-21 08:15:00 UTC" } }, NOW)).toBe(false);
});
