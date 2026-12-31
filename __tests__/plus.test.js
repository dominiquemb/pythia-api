const { isPlus, releasingForUser } = require("../plus");

const db = (rows) => ({ query: jest.fn(async () => rows) });
const member = [{ 1: 1 }];
const events = [{ label: "x", event_data: {} }];

test("membership comes from an unexpired row for that user", async () => {
  const d = db(member);
  expect(await isPlus(d, "u1")).toBe(true);
  expect(d.query.mock.calls[0][0]).toMatch(/active_until IS NULL OR active_until > UTC_TIMESTAMP\(\)/);
  expect(d.query.mock.calls[0][1]).toEqual(["u1"]);
  expect(await isPlus(db([]), "u1")).toBe(false);
});

test("a failed check keeps the feature locked", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  expect(await isPlus({ query: async () => { throw new Error("down"); } }, "u1")).toBe(false);
});

test("only members get releasing; others get the Plus note", async () => {
  expect(await releasingForUser(db([]), "u1", events, "my zodiacal releasing")).toMatch(/Pythia Plus feature/);
  const text = await releasingForUser(db(member), "u1", events, "my zodiacal releasing");
  expect(text).toMatch(/Zodiacal Releasing/);
  expect(text).not.toMatch(/Plus/);
});

test("other questions add nothing and skip the membership check", async () => {
  const d = db([]);
  expect(await releasingForUser(d, "u1", events, "What does my Moon mean?")).toBe("");
  expect(d.query).not.toHaveBeenCalled();
});
