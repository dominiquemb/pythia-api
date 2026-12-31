/**
 * Progressed charts were silently skipped: the saved birth date is not ISO, so it never parsed.
 */
const { DateTime } = require("luxon");
const { chartAt } = require("../server");
const { addProgressedCharts, birthMoment, progressedMoment } = require("../progressed-charts");

const now = DateTime.fromISO("2016-05-14T08:20:00Z", { zone: "utc" });
const saved = () => ({
  event_id: 7, label: "Test",
  event_data: { meta: { date: "1986-05-14 08:20:00 UTC", location: "London, UK", latitude: 51.5, longitude: -0.12 } },
});

test("the saved birth date is read as UTC", () => {
  expect(birthMoment(saved().event_data).toISO()).toBe("1986-05-14T08:20:00.000Z");
});

test("30 years of life are 30 days after birth, at the same UTC time", () => {
  expect(progressedMoment(birthMoment(saved().event_data), now).toISO()).toBe("1986-06-13T08:20:00.000Z");
});

test("the progressed chart is added for the requested chart only, without houses", () => {
  const charts = [saved(), { ...saved(), event_id: 8 }];
  const note = addProgressedCharts(charts, ["7"], chartAt, now);
  const { progressedChart } = charts[0];
  expect(progressedChart.meta.date).toBe("1986-06-13 08:20:00 UTC");
  expect(progressedChart.positions.Sun.sign).toBe("Gemini");
  expect(progressedChart.positions.Sun.sign_degrees).toBeCloseTo(21.9, 0);
  expect(progressedChart.houses).toBeNull();
  expect(charts[1].progressedChart).toBeUndefined();
  expect(note).toContain("2016-05-14");
});

test("an unreadable date is reported to the AI, and other charts still work", () => {
  const bad = { event_id: 9, label: "Broken", event_data: { meta: { date: "soon" } } };
  const charts = [bad, saved()];
  const note = addProgressedCharts(charts, [9, 7], chartAt, now);
  expect(note).toContain("unavailable for:** Broken");
  expect(charts[1].progressedChart).toBeDefined();
});
