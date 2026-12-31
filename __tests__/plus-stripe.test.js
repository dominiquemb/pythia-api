const crypto = require("node:crypto");
const express = require("express");
const request = require("supertest");
const { registerPlusRoutes, cancelStripeFor, keepRawBody, validSignature, accessUntil, saveSubscription } = require("../plus-stripe");

const now = Math.floor(Date.now() / 1000), DAY = 86400;
const settings = () => ({ secretKey: "sk_test_x", webhookSecret: "whsec_x", priceId: "price_1", siteUrl: "https://site.test", portalId: "bpc_1" });
const sub = (o = {}) => ({ id: "sub_1", object: "subscription", customer: "cus_1", status: "active", cancel_at_period_end: false, current_period_start: now - DAY, current_period_end: now + 29 * DAY, metadata: { app: "pythia", user_id: "u1" }, ...o });
const auth = (u = "u1") => ({ Authorization: "test-token-" + u });

// An in-memory plus_members table that understands the statements this file sends.
function setup({ rows = [], stripe = {}, config = settings } = {}) {
  const table = rows.map((r) => ({ ...r })), calls = [];
  const active = (r) => r.until === null || Date.parse(r.until + "Z") > Date.now();
  const pool = { query: async (sql, p) => {
    if (sql.startsWith("INSERT")) {
      const found = table.find((r) => r.user === p[0] && r.source === "stripe");
      if (found) Object.assign(found, { external_id: p[1], until: p[2] }); else table.push({ user: p[0], source: "stripe", external_id: p[1], until: p[2] });
    } else if (sql.startsWith("UPDATE")) {
      table.filter((r) => r.user === p[1] && r.source === "stripe" && r.external_id === p[2]).forEach((r) => { r.until = p[0]; });
    } else if (sql.includes("source = 'stripe'")) return table.filter((r) => r.user === p[0] && r.source === "stripe");
    else return table.filter((r) => r.user === p[0] && active(r));
  } };
  const http = { request: async ({ method, url, data }) => {
    const key = `${method} ${url.replace("https://api.stripe.com/v1/", "")}`;
    calls.push({ key, data: Object.fromEntries(new URLSearchParams(data || "")) });
    if (!(key in stripe)) throw Object.assign(new Error("404"), { response: { status: 404, data: { error: { message: "none" } } } });
    return { data: stripe[key] };
  } };
  const supabase = { auth: { getUser: async (t) => { const m = /^test-token-(.+)$/.exec(t); return { data: { user: m ? { id: m[1], email: "a@example.com" } : null } }; } } };
  const app = express();
  app.use(express.json({ verify: keepRawBody }));
  registerPlusRoutes(app, { pool, supabase, settings: config, http });
  return { app, table, calls, pool, http };
}
const signed = (body, secret = "whsec_x", t = now) => `t=${t},v1=${crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
const hook = (app, object, sig) => { const body = JSON.stringify({ data: { object } }); return request(app).post("/api/stripe/webhook").set("Content-Type", "application/json").set("Stripe-Signature", sig ?? signed(body)).send(body); };

beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));

test("access follows the subscription's state", () => {
  expect(accessUntil(sub())).toBe(now + 30 * DAY);
  expect(accessUntil(sub({ cancel_at_period_end: true }))).toBe(now + 29 * DAY);
  expect(accessUntil(sub({ status: "past_due" }))).toBe(now + 6 * DAY);
  for (const status of ["canceled", "unpaid", "incomplete", "incomplete_expired"]) expect(accessUntil(sub({ status }))).toBe(0);
});

test("signatures: genuine passes; forged, old or missing don't", () => {
  const body = Buffer.from("{}");
  expect(validSignature(body, signed("{}"), "whsec_x")).toBe(true);
  expect(validSignature(body, signed("{}", "other"), "whsec_x")).toBe(false);
  expect(validSignature(body, signed("{}", "whsec_x", now - 1000), "whsec_x")).toBe(false);
  expect(validSignature(body, undefined, "whsec_x")).toBe(false);
});

test("without settings Plus isn't on sale", async () => {
  const { app } = setup({ config: () => null });
  expect((await request(app).get("/api/plus").set(auth())).body).toEqual({ isPlus: false, sources: [], onSale: false, subscription: null });
  expect((await request(app).post("/api/plus/checkout").set(auth())).status).toBe(503);
  expect((await hook(app, sub())).status).toBe(400);
});

test("every member route needs a sign-in", async () => {
  const { app } = setup();
  expect((await request(app).get("/api/plus")).status).toBe(401);
  for (const r of ["checkout", "confirm", "portal"]) expect((await request(app).post(`/api/plus/${r}`)).status).toBe(401);
});

test("checkout is for the signed-in user, and not for someone who already has Plus", async () => {
  const stripe = { "POST checkout/sessions": { url: "https://checkout.test/1" } };
  const a = setup({ stripe });
  expect((await request(a.app).post("/api/plus/checkout").set(auth())).body.url).toBe("https://checkout.test/1");
  expect(a.calls[0].data).toMatchObject({ mode: "subscription", "line_items[0][price]": "price_1", client_reference_id: "u1", "subscription_data[metadata][user_id]": "u1", "subscription_data[metadata][app]": "pythia" });
  const b = setup({ stripe, rows: [{ user: "u1", source: "manual", until: null }] });
  expect((await request(b.app).post("/api/plus/checkout").set(auth())).status).toBe(409);
  expect(b.calls).toHaveLength(0);
});

test("a finished checkout gives access only to its own buyer", async () => {
  const stripe = { "GET checkout/sessions/cs_1": { client_reference_id: "u1", subscription: "sub_1" }, "GET subscriptions/sub_1": sub() };
  const { app, table } = setup({ stripe });
  expect((await request(app).post("/api/plus/confirm").set(auth("u2")).send({ sessionId: "cs_1" })).status).toBe(403);
  expect(table).toHaveLength(0);
  expect((await request(app).post("/api/plus/confirm").set(auth()).send({ sessionId: "cs_1" })).body).toEqual({ isPlus: true });
  expect(table[0]).toMatchObject({ user: "u1", external_id: "sub_1" });
});

test("webhooks: access starts and ends; forged ones and other products are ignored", async () => {
  const stripe = { "GET subscriptions/sub_1": sub() };
  const { app, table } = setup({ stripe });
  expect((await hook(app, sub(), "t=1,v1=00")).status).toBe(400);
  expect(table).toHaveLength(0);
  expect((await hook(app, sub())).status).toBe(200);
  expect(table).toHaveLength(1);
  stripe["GET subscriptions/sub_1"] = sub({ status: "canceled" });
  await hook(app, sub());
  expect(Date.parse(table[0].until + "Z")).toBeLessThanOrEqual(Date.now());
  stripe["GET subscriptions/sub_9"] = sub({ id: "sub_9", metadata: {} });
  expect((await hook(app, sub({ id: "sub_9" }))).status).toBe(200);
  expect(table).toHaveLength(1);
});

test("an old subscription ending doesn't end a newer one", async () => {
  const { pool, table } = setup();
  await saveSubscription(pool, sub({ id: "sub_new" }));
  await saveSubscription(pool, sub({ id: "sub_old", status: "canceled" }));
  expect(table[0]).toMatchObject({ external_id: "sub_new" });
  expect(Date.parse(table[0].until + "Z")).toBeGreaterThan(Date.now());
});

test("a Stripe outage makes the webhook retry", async () => {
  expect((await hook(setup().app, sub())).status).toBe(500);
});

test("deleting an account cancels its subscription, and fails if that isn't possible", async () => {
  const rows = [{ user: "u1", source: "stripe", external_id: "sub_1", until: "2099-01-01 00:00:00" }];
  const a = setup({ rows, stripe: { "GET subscriptions/sub_1": sub(), "DELETE subscriptions/sub_1": {} } });
  await cancelStripeFor(a.pool, "u1", { settings, http: a.http });
  expect(a.calls.map((c) => c.key)).toContain("DELETE subscriptions/sub_1");
  await cancelStripeFor(a.pool, "nobody", { settings, http: a.http });
  await expect(cancelStripeFor(a.pool, "u1", { settings, http: setup().http })).rejects.toThrow();
});
