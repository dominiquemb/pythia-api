const request = require("supertest");

const AUTH = { Authorization: "test-token-u1" };
const NOW = new Date("2027-01-15T10:00:00Z");

// A small chat_usage table, with everything else the chat routes ask for.
function memory({ plus = false } = {}) {
  const used = new Map();
  const key = (u, m) => `${u}|${m}`;
  const query = jest.fn(async (sql, params = []) => {
    if (/FROM plus_members/.test(sql)) return plus ? [{ 1: 1 }] : [];
    if (/^INSERT IGNORE INTO chat_usage/.test(sql)) { const k = key(params[0], params[1]); if (!used.has(k)) used.set(k, 0); return { affectedRows: 1 }; }
    if (/SET used = used \+ 1/.test(sql)) {
      const k = key(params[0], params[1]);
      if (used.get(k) >= params[2]) return { affectedRows: 0 };
      used.set(k, used.get(k) + 1); return { affectedRows: 1 };
    }
    if (/SET used = used - 1/.test(sql)) { const k = key(params[0], params[1]); used.set(k, used.get(k) - 1); return { affectedRows: 1 }; }
    if (/^SELECT used FROM chat_usage/.test(sql)) { const n = used.get(key(params[0], params[1])); return n === undefined ? [] : [{ used: n }]; }
    if (/FROM user_query_stats/.test(sql)) return [];
    if (/user_query_stats/.test(sql)) return { affectedRows: 1 };
    throw new Error("unexpected query: " + sql);
  });
  return { query, used };
}

describe("counting", () => {
  const { chatStatus, takeChat } = require("../chat-limit");

  test("free accounts get 20 a month, then a clear message", async () => {
    const db = memory();
    for (let i = 1; i <= 20; i++) expect((await takeChat(db, "u1", NOW)).status.left).toBe(20 - i);
    const over = await takeChat(db, "u1", NOW);
    expect(over.ok).toBe(false);
    expect(over.message).toBe("You’ve used your 20 free chats this month. Pythia Plus includes 200 a month, or you can ask again from February 1.");
    expect(over.status).toEqual({ isPlus: false, limit: 20, used: 20, left: 0, resetsOn: "2027-02-01" });
    await over.refund();
    expect((await chatStatus(db, "u1", NOW)).used).toBe(20);
  });

  test("Plus gets 200, and subscribing after running out opens the rest", async () => {
    const free = memory(); free.used.set("u1|2027-01", 20);
    expect((await takeChat(free, "u1", NOW)).ok).toBe(false);
    const plus = memory({ plus: true }); plus.used.set("u1|2027-01", 20);
    expect((await takeChat(plus, "u1", NOW)).status).toMatchObject({ isPlus: true, limit: 200, left: 179 });
    plus.used.set("u1|2027-01", 200);
    expect((await takeChat(plus, "u1", NOW)).message).toMatch(/^You’ve used all 200 of your chats this month\. You can ask again from February 1\.$/);
  });

  test("someone whose Plus ends is never shown a negative number", async () => {
    const db = memory(); db.used.set("u1|2027-01", 90);
    expect((await chatStatus(db, "u1", NOW)).left).toBe(0);
  });

  test("a new month starts again, also across the year", async () => {
    const db = memory(); db.used.set("u1|2027-12", 20);
    expect((await chatStatus(db, "u1", new Date("2027-12-31T23:59:59Z")))).toMatchObject({ left: 0, resetsOn: "2028-01-01" });
    expect((await chatStatus(db, "u1", new Date("2028-01-01T00:00:00Z"))).left).toBe(20);
  });

  test("a chat is given back once, however often it is asked for", async () => {
    const db = memory();
    const chat = await takeChat(db, "u1", NOW);
    await chat.refund(); await chat.refund();
    expect((await chatStatus(db, "u1", NOW)).used).toBe(0);
  });
});

describe("routes", () => {
  const { app } = require("../server");
  let db, query;
  const use = (o) => { db = memory(o); query = jest.spyOn(global.fakeDb, "query").mockImplementation(db.query); };
  const month = () => `u1|${new Date().toISOString().slice(0, 7)}`;
  beforeEach(() => { use(); jest.spyOn(console, "error").mockImplementation(() => {}); jest.spyOn(console, "log").mockImplementation(() => {}); });
  afterEach(() => jest.restoreAllMocks());

  const chat = () => request(app).post("/api/chat").set(AUTH).send({ userId: "u1", userMessage: "What is a rising sign?", saveToHistory: false });
  const single = () => request(app).post("/api/query").set(AUTH).send({ userId: "u1", userQuestion: "What is a rising sign?", chartData: "[]" });

  test("the count is for the signed-in person only", async () => {
    expect((await request(app).get("/api/chat-limit")).status).toBe(401);
    expect((await request(app).get("/api/chat-limit").set(AUTH)).body).toMatchObject({ limit: 20, left: 20, isPlus: false });
  });

  test.each([["chat", chat], ["one-time answer", single]])("no chats left stops a %s before the AI is called", async (_, send) => {
    db.used.set(month(), 20);
    const res = await send();
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ limitReached: true, chats: { left: 0, limit: 20 } });
    expect(res.body.error).toMatch(/20 free chats/);
  });

  // The AI is unavailable in tests, so this is what a failed answer looks like.
  test.each([["chat", chat], ["one-time answer", single]])("a failed %s isn't counted", async (_, send) => {
    const res = await send();
    expect(res.status).toBe(500);
    expect(query.mock.calls.some(([sql]) => /used \+ 1/.test(sql))).toBe(true);
    expect(db.used.get(month())).toBe(0);
  });
});
