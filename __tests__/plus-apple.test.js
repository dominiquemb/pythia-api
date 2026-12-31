const express = require("express");
const request = require("supertest");
const { registerApplePlusRoutes, defaultVerifiers } = require("../plus-apple");

const DAY = 86400000, HOUR = 3600000, U1 = "aaaaaaaa-0000-4000-8000-000000000001", U2 = "aaaaaaaa-0000-4000-8000-000000000002";
const sql = (ms) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
const end = Math.floor(Date.now() / 1000) * 1000 + 30 * DAY;
const tx = (o = {}) => ({ productId: "pythia_plus_monthly", originalTransactionId: "100", environment: "Production", expiresDate: end, appAccountToken: U1, ...o });

// Stands in for Apple's signature check: "good:" is signed, anything else is forged.
const decode = async (s) => { if (!s.startsWith("good:")) throw { status: 1 }; return JSON.parse(s.slice(5)); };
const fake = { verifyAndDecodeTransaction: decode, verifyAndDecodeNotification: decode, verifyAndDecodeRenewalInfo: decode };
const sign = (o) => "good:" + JSON.stringify(o);

function setup(rows = [], verifiers = [fake]) {
  const table = rows.map((r) => ({ ...r }));
  const pool = { query: async (q, p) => {
    if (q.startsWith("SELECT")) return table.filter((r) => r.external_id === p[0]);
    if (q.startsWith("INSERT")) {
      const row = { user_id: p[0], external_id: p[1], until: p[2] }, i = table.findIndex((r) => r.user_id === p[0]);
      if (i < 0) table.push(row); else table[i] = row;
    } else if (q.includes("active_until > ?")) table.filter((r) => r.external_id === p[1] && r.until > p[2] && r.until <= p[3]).forEach((r) => { r.until = p[0]; });
    else table.filter((r) => r.external_id === p[1] && r.until < p[2]).forEach((r) => { r.until = p[0]; });
  } };
  const supabase = { auth: { getUser: async (t) => ({ data: { user: t ? { id: t } : null } }) } };
  const app = express(); app.use(express.json());
  registerApplePlusRoutes(app, { pool, supabase, verifiers });
  const buy = (user, ...list) => request(app).post("/api/plus/apple").set("Authorization", user).send({ transactions: list });
  const notify = (t, renewal) => request(app).post("/api/apple/notifications").send({ signedPayload: sign({ data: { signedTransactionInfo: sign(t), ...(renewal ? { signedRenewalInfo: sign(renewal) } : {}) } }) });
  return { app, table, buy, notify };
}
beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));

test("a signed purchase gives Plus until it ends", async () => {
  const { buy, table } = setup();
  expect((await buy(U1, sign(tx({ appAccountToken: U1.toUpperCase() })))).body).toEqual({ isPlus: true });
  expect(table).toEqual([{ user_id: U1, external_id: "100", until: sql(end + HOUR) }]);
});

test("forged, foreign, expired, refunded and unsigned-in purchases give nothing", async () => {
  const { buy, table } = setup();
  expect((await buy(U1, "forged")).status).toBe(400);
  expect((await buy("", sign(tx()))).status).toBe(401);
  expect((await buy(U1)).status).toBe(400);
  for (const t of [tx({ productId: "other" }), tx({ expiresDate: Date.now() - DAY }), tx({ revocationDate: Date.now() })]) {
    expect((await buy(U1, sign(t))).body).toEqual({ isPlus: false });
  }
  expect(table).toEqual([]);
});

test("one subscription can't unlock a second account", async () => {
  const { buy, table } = setup();
  await buy(U1, sign(tx()));
  expect((await buy(U2, sign(tx()))).status).toBe(409);
  expect((await buy(U2, sign(tx({ appAccountToken: undefined })))).status).toBe(409);
  expect(table).toHaveLength(1);
});

test("sandbox purchases are marked", async () => {
  const { buy, table } = setup();
  await buy(U1, sign(tx({ environment: "Sandbox" })));
  expect(table[0].external_id).toBe("sandbox:100");
});

test("renewals extend, late notices don't shorten, and grace periods count", async () => {
  const { notify, table } = setup([{ user_id: U1, external_id: "100", until: sql(end + HOUR) }]);
  await notify(tx({ expiresDate: end - 30 * DAY }));
  expect(table[0].until).toBe(sql(end + HOUR));
  await notify(tx(), { gracePeriodExpiresDate: end + 6 * DAY });
  expect(table[0].until).toBe(sql(end + 6 * DAY + HOUR));
  await notify(tx({ expiresDate: end + 30 * DAY }));
  expect(table[0].until).toBe(sql(end + 30 * DAY + HOUR));
});

test("a refund ends the running period only, and unknown subscriptions are never added", async () => {
  const { notify, table } = setup([{ user_id: U1, external_id: "100", until: sql(end + HOUR) }]);
  const now = Math.floor(Date.now() / 1000) * 1000;
  await notify(tx({ expiresDate: end - 30 * DAY, revocationDate: now }));
  expect(table[0].until).toBe(sql(end + HOUR));
  await notify(tx({ revocationDate: now }));
  expect(table[0].until).toBe(sql(now));
  expect((await notify(tx({ originalTransactionId: "999" }))).status).toBe(200);
  expect(table).toHaveLength(1);
});

test("the real checker refuses made-up data", async () => {
  const { app, buy, table } = setup([], defaultVerifiers);
  const forged = [{ alg: "ES256", x5c: ["AA==", "AA==", "AA=="] }, tx()].map((o) => Buffer.from(JSON.stringify(o)).toString("base64url")).join(".") + ".AAAA";
  expect((await buy(U1, forged)).status).toBe(400);
  expect((await request(app).post("/api/apple/notifications").send({ signedPayload: forged })).status).toBe(400);
  expect((await request(app).post("/api/apple/notifications").send({})).status).toBe(400);
  expect(table).toEqual([]);
});
