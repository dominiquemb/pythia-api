// Pythia Plus on the website: Stripe checkout, managing or cancelling, and keeping plus_members in step.
// Settings live in keys/stripe.json (never committed), written by scripts/setup-stripe.js.
// Without that file Plus is simply not on sale.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const axios = require("axios");

const SETTINGS = path.join(__dirname, "keys", "stripe.json");
const API_VERSION = "2024-06-20"; // pinned: later versions move current_period_end
const APP = "pythia"; // marks our subscriptions; the Stripe account also serves other products
const DAY = 86400;
const SIGNATURE_TOLERANCE = 300;

function loadSettings() {
  try {
    const s = JSON.parse(fs.readFileSync(SETTINGS, "utf8"));
    return s.secretKey && s.webhookSecret && s.priceId && s.siteUrl ? s : null;
  } catch { return null; }
}

/** Minimal Stripe client. Errors never include the key or the request. */
function stripeClient(secretKey, http = axios) {
  return async (method, resource, params, idempotencyKey) => {
    try {
      const res = await http.request({
        method, url: `https://api.stripe.com/v1/${resource}`, timeout: 20000,
        data: params ? new URLSearchParams(params).toString() : undefined,
        headers: {
          Authorization: `Bearer ${secretKey}`, "Stripe-Version": API_VERSION,
          ...(params ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        },
      });
      return res.data;
    } catch (e) {
      const err = new Error(`Stripe ${method} ${resource.split("/")[0]}: ${e.response?.data?.error?.message || e.message}`);
      err.status = e.response?.status;
      err.code = e.response?.data?.error?.code;
      throw err;
    }
  };
}

function validSignature(rawBody, header, secret, now = Date.now() / 1000) {
  const parts = String(header || "").split(",").map((p) => p.split("="));
  const time = Number(parts.find(([k]) => k === "t")?.[1]);
  if (!rawBody || !time || Math.abs(now - time) > SIGNATURE_TOLERANCE) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${time}.`).update(rawBody).digest();
  return parts.some(([k, v]) => {
    const given = k === "v1" ? Buffer.from(v || "", "hex") : Buffer.alloc(0);
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}

/** Unix time until which a subscription gives access; 0 when it gives none. */
function accessUntil(sub) {
  if (["active", "trialing"].includes(sub.status)) {
    // A day's grace covers the delay between a renewal and Stripe telling us about it.
    return sub.current_period_end + (sub.cancel_at_period_end ? 0 : DAY);
  }
  // A failed renewal: a week for Stripe to retry the card.
  if (sub.status === "past_due") return sub.current_period_start + 7 * DAY;
  return 0;
}

const sqlTime = (unix) => new Date(unix * 1000).toISOString().slice(0, 19).replace("T", " ");

async function saveSubscription(db, sub, now = Math.floor(Date.now() / 1000)) {
  const userId = sub.metadata?.user_id;
  if (sub.metadata?.app !== APP || !userId) return false;
  const until = accessUntil(sub);
  if (until > now) {
    await db.query(
      `INSERT INTO plus_members (user_id, source, external_id, active_until) VALUES (?, 'stripe', ?, ?)
       ON DUPLICATE KEY UPDATE external_id = VALUES(external_id), active_until = VALUES(active_until)`,
      [userId, sub.id, sqlTime(until)]
    );
    return true;
  }
  // Only ends access that came from this same subscription, so an old one can't end a newer one.
  await db.query(
    "UPDATE plus_members SET active_until = ? WHERE user_id = ? AND source = 'stripe' AND external_id = ?",
    [sqlTime(until || now), userId, sub.id]
  );
  return false;
}

/** Before deleting an account: stop its subscription, so nobody pays for an account that is gone. */
async function cancelStripeFor(db, userId, { settings = loadSettings, http } = {}) {
  const [row] = await db.query("SELECT external_id FROM plus_members WHERE user_id = ? AND source = 'stripe'", [userId]);
  if (!row?.external_id) return;
  const s = settings();
  if (!s) throw new Error("Stripe settings are missing, so the subscription can't be cancelled");
  const stripe = stripeClient(s.secretKey, http);
  const sub = await stripe("GET", `subscriptions/${row.external_id}`);
  if (!["canceled", "incomplete_expired"].includes(sub.status)) await stripe("DELETE", `subscriptions/${row.external_id}`);
}

const WEBHOOK_PATH = "/api/stripe/webhook";

function registerPlusRoutes(app, { pool, supabase, settings = loadSettings, http }) {
  const signedIn = (handler) => async (req, res) => {
    try {
      const { data } = await supabase.auth.getUser(req.headers.authorization || "");
      if (!data?.user) return res.status(401).json({ error: "Please sign in again." });
      const s = settings();
      await handler(req, res, data.user, s, s && stripeClient(s.secretKey, http));
    } catch (e) {
      console.error(`Plus ${req.method} ${req.path} failed:`, e.message);
      res.status(500).json({ error: "Something went wrong with Pythia Plus. Please try again." });
    }
  };
  const activeRows = (userId) => pool.query(
    "SELECT source, external_id FROM plus_members WHERE user_id = ? AND (active_until IS NULL OR active_until > UTC_TIMESTAMP())", [userId]);
  const stripeRow = async (userId) =>
    (await pool.query("SELECT external_id FROM plus_members WHERE user_id = ? AND source = 'stripe'", [userId]))[0];

  app.get("/api/plus", signedIn(async (req, res, user, s, stripe) => {
    const rows = await activeRows(user.id);
    const own = rows.find((r) => r.source === "stripe");
    let subscription = null;
    if (own && stripe) {
      try {
        const sub = await stripe("GET", `subscriptions/${own.external_id}`);
        subscription = { status: sub.status, renews: !sub.cancel_at_period_end, periodEnd: new Date(sub.current_period_end * 1000).toISOString() };
      } catch (e) { console.error("Plus: could not read the subscription:", e.message); }
    }
    res.json({ isPlus: rows.length > 0, sources: rows.map((r) => r.source), onSale: Boolean(s), subscription });
  }));

  app.post("/api/plus/checkout", signedIn(async (req, res, user, s, stripe) => {
    if (!s) return res.status(503).json({ error: "Pythia Plus isn't on sale yet." });
    if ((await activeRows(user.id)).length) return res.status(409).json({ error: "You already have Pythia Plus." });
    const previous = await stripeRow(user.id);
    let customer = null;
    if (previous?.external_id) {
      const sub = await stripe("GET", `subscriptions/${previous.external_id}`).catch((e) => { if (e.status === 404) return null; throw e; });
      if (sub && await saveSubscription(pool, sub)) return res.status(409).json({ error: "You already have Pythia Plus." });
      if (sub && ["past_due", "unpaid"].includes(sub.status)) {
        return res.status(409).json({ error: "Your last payment didn't go through. Update your card under Manage subscription.", manage: true });
      }
      customer = sub?.customer || null;
    }
    const session = await stripe("POST", "checkout/sessions", {
      mode: "subscription",
      "line_items[0][price]": s.priceId, "line_items[0][quantity]": "1",
      client_reference_id: user.id,
      ...(customer ? { customer } : user.email ? { customer_email: user.email } : {}),
      "subscription_data[metadata][app]": APP, "subscription_data[metadata][user_id]": user.id,
      success_url: `${s.siteUrl}/plus?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${s.siteUrl}/plus`,
    }, `plus-${user.id}-${customer || "new"}-${Math.floor(Date.now() / 600000)}`); // a double click opens the same checkout
    res.json({ url: session.url });
  }));

  // Coming back from checkout: give access straight away instead of waiting for the webhook.
  app.post("/api/plus/confirm", signedIn(async (req, res, user, s, stripe) => {
    const id = req.body?.sessionId;
    if (!s || !/^cs_[A-Za-z0-9_]+$/.test(String(id || ""))) return res.status(400).json({ error: "Unknown checkout." });
    const session = await stripe("GET", `checkout/sessions/${id}`);
    if (session.client_reference_id !== user.id || !session.subscription) return res.status(403).json({ error: "Unknown checkout." });
    res.json({ isPlus: await saveSubscription(pool, await stripe("GET", `subscriptions/${session.subscription}`)) });
  }));

  app.post("/api/plus/portal", signedIn(async (req, res, user, s, stripe) => {
    const row = await stripeRow(user.id);
    if (!s || !row?.external_id) return res.status(404).json({ error: "There is no website subscription on this account." });
    const sub = await stripe("GET", `subscriptions/${row.external_id}`);
    const session = await stripe("POST", "billing_portal/sessions", {
      customer: sub.customer, return_url: `${s.siteUrl}/plus`, ...(s.portalId ? { configuration: s.portalId } : {}),
    });
    res.json({ url: session.url });
  }));

  app.post(WEBHOOK_PATH, async (req, res) => {
    const s = settings();
    if (!s || !validSignature(req.rawBody, req.headers["stripe-signature"], s.webhookSecret)) return res.status(400).json({ error: "Invalid signature" });
    const object = req.body?.data?.object || {};
    const id = object.object === "subscription" ? object.id : object.object === "checkout.session" ? object.subscription : null;
    try {
      // Events can arrive late or out of order, so always read the current state from Stripe.
      if (id) await saveSubscription(pool, await stripeClient(s.secretKey, http)("GET", `subscriptions/${id}`));
      res.json({ received: true });
    } catch (e) {
      console.error("Stripe webhook failed:", e.message);
      res.status(500).json({ error: "Could not process the event" }); // Stripe tries again later
    }
  });
}

/** For express.json({ verify }): the webhook's signature covers the exact bytes received. */
const keepRawBody = (req, res, buf) => { if (req.originalUrl.startsWith(WEBHOOK_PATH)) req.rawBody = Buffer.from(buf); };

module.exports = { registerPlusRoutes, cancelStripeFor, keepRawBody, stripeClient, validSignature, accessUntil, saveSubscription, SETTINGS, WEBHOOK_PATH };
