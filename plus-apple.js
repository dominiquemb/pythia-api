// Pythia Plus in the iPhone app: checks Apple's signed purchases and keeps plus_members in step.
// Everything Apple sends is signed, so no App Store key is needed here.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { SignedDataVerifier, Environment } = require("@apple/app-store-server-library");

const BUNDLE_ID = "cc.dominique.pythia.mobile";
const APP_ID = 6845126114;
const PRODUCTS = ["pythia_plus_monthly"];
const HOUR = 3600000; // covers the delay between a renewal and Apple telling us about it
const root = new crypto.X509Certificate(fs.readFileSync(path.join(__dirname, "apple-root-ca-g3.pem"))).raw;

/** App Review and TestFlight buy in Apple's sandbox, so both environments are accepted; the signature check is the same. */
const defaultVerifiers = [Environment.PRODUCTION, Environment.SANDBOX].map((env) => new SignedDataVerifier([root], true, env, BUNDLE_ID, APP_ID));

/** Tries production, then the sandbox. Throws when neither accepts the signature. */
async function verify(verifiers, method, signed) {
  let failure;
  for (const v of verifiers) {
    try { return { data: await v[method](signed), verifier: v }; } catch (e) { failure = e; }
  }
  throw Object.assign(new Error(`Apple signature rejected (status ${failure?.status ?? "unknown"})`), { rejected: true });
}

const sqlTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
// Sandbox purchases are marked, so they can be told apart from paid ones.
const externalId = (tx) => (tx.environment === "Production" ? "" : "sandbox:") + tx.originalTransactionId;
const ours = (tx) => PRODUCTS.includes(tx.productId) && tx.originalTransactionId && tx.expiresDate;

function registerApplePlusRoutes(app, { pool, supabase, verifiers = defaultVerifiers }) {
  // The app sends its current purchases after buying, after restoring and when it opens.
  app.post("/api/plus/apple", async (req, res) => {
    try {
      const { data } = await supabase.auth.getUser(req.headers.authorization || "");
      if (!data?.user) return res.status(401).json({ error: "Please sign in again." });
      const user = data.user.id, signed = req.body?.transactions;
      if (!Array.isArray(signed) || !signed.length || signed.length > 10 || signed.some((s) => typeof s !== "string" || s.length > 20000)) {
        return res.status(400).json({ error: "No purchase was sent." });
      }
      let best = null, elsewhere = false;
      for (const s of signed) {
        const { data: tx } = await verify(verifiers, "verifyAndDecodeTransaction", s);
        if (!ours(tx) || tx.revocationDate || tx.expiresDate + HOUR <= Date.now()) continue;
        // The app puts the Pythia account in every purchase, so one subscription can't unlock several accounts.
        if (tx.appAccountToken && tx.appAccountToken.toLowerCase() !== user.toLowerCase()) { elsewhere = true; continue; }
        if (!best || tx.expiresDate > best.expiresDate) best = tx;
      }
      if (best) {
        const id = externalId(best);
        const [owner] = await pool.query("SELECT user_id FROM plus_members WHERE source = 'apple' AND external_id = ?", [id]);
        if (owner && owner.user_id !== user) { elsewhere = true; best = null; }
        else {
          await pool.query(
            `INSERT INTO plus_members (user_id, source, external_id, active_until) VALUES (?, 'apple', ?, ?)
             ON DUPLICATE KEY UPDATE external_id = VALUES(external_id), active_until = VALUES(active_until)`,
            [user, id, sqlTime(best.expiresDate + HOUR)]
          );
        }
      }
      if (!best && elsewhere) return res.status(409).json({ error: "This Apple subscription belongs to another Pythia account. Sign in to that account to use it." });
      res.json({ isPlus: Boolean(best) });
    } catch (e) {
      console.error("Apple purchase check failed:", e.message);
      if (e.rejected) return res.status(400).json({ error: "Apple's receipt for this purchase couldn't be confirmed. Please try Restore purchases." });
      res.status(500).json({ error: "The purchase couldn't be checked. Please try Restore purchases in a moment." });
    }
  });

  // Renewals, cancellations and refunds, sent by Apple. Only updates subscriptions the app has linked to an
  // account, so a late notice can't bring back a deleted one.
  app.post("/api/apple/notifications", async (req, res) => {
    try {
      const signed = req.body?.signedPayload;
      if (typeof signed !== "string") return res.status(400).json({ error: "Invalid notification" });
      const { data: note, verifier } = await verify(verifiers, "verifyAndDecodeNotification", signed);
      if (note.data?.signedTransactionInfo) {
        const tx = await verifier.verifyAndDecodeTransaction(note.data.signedTransactionInfo);
        const renewal = note.data.signedRenewalInfo ? await verifier.verifyAndDecodeRenewalInfo(note.data.signedRenewalInfo) : null;
        if (ours(tx)) {
          if (tx.revocationDate) {
            // A refund ends access only if it is for the period now running, not an earlier one.
            await pool.query(
              "UPDATE plus_members SET active_until = ? WHERE source = 'apple' AND external_id = ? AND active_until > ? AND active_until <= ?",
              [sqlTime(tx.revocationDate), externalId(tx), sqlTime(tx.revocationDate), sqlTime(Math.max(tx.expiresDate, renewal?.gracePeriodExpiresDate || 0) + HOUR)]
            );
          } else {
            // Notices can arrive out of order, so an older one never shortens access.
            const until = sqlTime(Math.max(tx.expiresDate, renewal?.gracePeriodExpiresDate || 0) + HOUR);
            await pool.query(
              "UPDATE plus_members SET active_until = ? WHERE source = 'apple' AND external_id = ? AND active_until < ?",
              [until, externalId(tx), until]
            );
          }
        }
      }
      res.json({ received: true });
    } catch (e) {
      console.error("Apple notification failed:", e.message);
      res.status(e.rejected ? 400 : 500).json({ error: "Could not process the notification" }); // Apple tries again later
    }
  });
}

module.exports = { registerApplePlusRoutes, defaultVerifiers };
