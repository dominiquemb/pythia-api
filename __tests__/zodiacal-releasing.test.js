const fs = require("node:fs");
const path = require("node:path");
const { asksAboutReleasing, toInput, releasingContext } = require("../zodiacal-releasing");

// George W. Bush, the published example in Chris Brennan's writing on releasing.
const bush = { label: "Bush", event_data: { meta: { date: "1946-07-06 11:26:00 UTC", latitude: 41.3083, longitude: -72.9279 }, houses: { system: "P" } } };
const installed = fs.existsSync(path.join(__dirname, "../releasing/venv/bin/python"));

test("only releasing questions trigger it", () => {
  for (const q of ["What does my zodiacal releasing say?", "When is my next loosing of the bond?", "Explain my ZR periods", "releasing from Spirit"]) expect(asksAboutReleasing(q)).toBe(true);
  for (const q of ["What does my Moon mean?", "How do I work on releasing anger?", "Is there a strong bond between us?", undefined]) expect(asksAboutReleasing(q)).toBe(false);
});

test("charts without a birth time, place or houses are not released", () => {
  expect(toInput(bush)).toEqual({ utc: "1946-07-06T11:26:00", lat: 41.3083, lng: -72.9279 });
  expect(toInput({ event_data: { ...bush.event_data, houses: null } })).toBeNull();
  expect(toInput({ event_data: { meta: { date: "bad" } } })).toBeNull();
  expect(toInput(null)).toBeNull();
});

test("other questions add nothing, and a missing chart says not to guess", async () => {
  expect(await releasingContext([bush], "What does my Moon mean?")).toBe("");
  expect(await releasingContext([{ label: "x", event_data: {} }], "my zodiacal releasing")).toMatch(/do not state or estimate/);
});

(installed ? test : test.skip)("gives the published dates", async () => {
  const text = await releasingContext([bush], "zodiacal releasing please");
  expect(text).toMatch(/Lot of Fortune in Scorpio/);
  expect(text).toMatch(/L1 Leo 1998-10-01 to 2017-06-23 \(PEAK, 10th from Fortune\)/);
  expect(text).toMatch(/Aquarius 2016-01-30 to [\d-]+ \(angular, 4th from Fortune; LOOSING OF THE BOND\)/);
}, 30000);
