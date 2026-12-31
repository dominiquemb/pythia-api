#!/usr/bin/env node
// Sets up Pythia Plus in Stripe. Asks for the secret key without showing it, then creates (or reuses)
// the product, the $6.99 monthly price, the webhook and the self-service page, and saves keys/stripe.json.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");
const { stripeClient, SETTINGS, WEBHOOK_PATH } = require("../plus-stripe");

const SITE = "https://pythia-astrology.com";
const HOOK = `https://dominique.cc/astrology${WEBHOOK_PATH}`;
const LOOKUP = "pythia_plus_monthly_699";

function ask(question, hidden) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write("\n"); resolve(a.trim()); });
    if (hidden) rl._writeToOutput = () => {};
  });
}

// The last outcome, without any key, so a failed run can be looked into afterwards.
const LOG = path.join(os.homedir(), ".pythia-stripe-setup.log");
const note = (text) => fs.appendFileSync(LOG, `${new Date().toISOString()} ${text.replace(/[srp]k_\S+/g, "(key)")}\n`, { mode: 0o600 });

async function askForKey() {
  for (;;) {
    const answer = await ask("Paste the Stripe secret key for Xocolatl LLC, then press Return (nothing will show): ", true);
    const key = answer.match(/(sk|rk)_(live|test)_[A-Za-z0-9]+/)?.[0];
    if (key) { console.log("Key received."); return key; }
    note(answer ? "The pasted text had no secret key in it" : "Return was pressed without a key");
    console.log(answer ? "That isn't a secret key. It starts with sk_live_ or rk_live_ (not pk_). Try again." : "Nothing was pasted. Try again.");
  }
}

// A pasted key can bring an extra Return with it, so only a typed answer counts.
async function confirmed() {
  for (;;) {
    const answer = (await ask("Continue? Type yes or no: ")).toLowerCase();
    if (["y", "yes"].includes(answer)) return true;
    if (["n", "no"].includes(answer)) return false;
  }
}

(async () => {
  note("Started");
  const key = await askForKey();
  const live = key.includes("_live_");
  const stripe = stripeClient(key);
  const account = await stripe("GET", "account");
  const name = account.settings?.dashboard?.display_name || account.business_profile?.name || account.id;
  console.log(`\nStripe account: ${name} (${live ? "LIVE: real payments" : "test mode: no real payments"})`);
  if (live && !account.charges_enabled) throw new Error("This account can't take payments yet. Finish its setup in the Stripe dashboard first.");
  console.log(`This will put Pythia Plus on sale at $6.99 a month on ${SITE}/plus.`);
  note(`Key accepted for ${name}, ${live ? "live" : "test"} mode`);
  if (!(await confirmed())) { note("Stopped at the yes/no question"); return console.log("Stopped. Nothing was changed."); }

  let price = (await stripe("GET", `prices?active=true&lookup_keys[]=${LOOKUP}`)).data[0];
  if (!price) {
    const product = await stripe("POST", "products", { name: "Pythia Plus", description: "Personal zodiacal releasing periods in Pythia", "metadata[app]": "pythia" });
    price = await stripe("POST", "prices", { product: product.id, currency: "usd", unit_amount: "699", "recurring[interval]": "month", lookup_key: LOOKUP });
  }
  const old = JSON.parse(fs.existsSync(SETTINGS) ? fs.readFileSync(SETTINGS, "utf8") : "{}");
  const hooks = (await stripe("GET", "webhook_endpoints?limit=100")).data.filter((h) => h.url === HOOK);
  let webhookSecret = hooks.some((h) => h.id === old.webhookId) && old.webhookSecret;
  let webhookId = old.webhookId;
  if (!webhookSecret) {
    // The signing secret is only shown on creation, so a leftover endpoint of ours is replaced.
    for (const h of hooks) await stripe("DELETE", `webhook_endpoints/${h.id}`);
    const hook = await stripe("POST", "webhook_endpoints", {
      url: HOOK, "enabled_events[0]": "checkout.session.completed", "enabled_events[1]": "customer.subscription.created",
      "enabled_events[2]": "customer.subscription.updated", "enabled_events[3]": "customer.subscription.deleted",
    });
    webhookSecret = hook.secret; webhookId = hook.id;
  }
  const sameMode = old.live === live;
  const portalId = (sameMode && old.portalId) || (await stripe("POST", "billing_portal/configurations", {
    "business_profile[headline]": "Pythia Plus", "business_profile[privacy_policy_url]": `${SITE}/privacy`,
    "features[invoice_history][enabled]": "true", "features[payment_method_update][enabled]": "true",
    "features[subscription_cancel][enabled]": "true", "features[subscription_cancel][mode]": "at_period_end",
  })).id;
  const temp = `${SETTINGS}.new`;
  fs.writeFileSync(temp, JSON.stringify({ live, secretKey: key, webhookSecret, webhookId, priceId: price.id, portalId, siteUrl: SITE }, null, 2), { mode: 0o600 });
  fs.renameSync(temp, SETTINGS);
  note("Finished");
  console.log(`\nDone. Pythia Plus is ${live ? "on sale" : "set up in test mode"} at ${SITE}/plus`);
})().catch((e) => { note(`Failed: ${e.message}`); console.error(`\nNot finished: ${e.message}`); process.exit(1); });
