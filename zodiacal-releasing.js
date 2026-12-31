// Real zodiacal releasing dates for the AI's answers, so it never has to guess them.
// Runs releasing/calculate.py (Stellium) only when a question is about releasing.
const { spawn } = require("node:child_process");
const path = require("node:path");

const DIR = path.join(__dirname, "releasing");
const TIMEOUT_MS = 20000;
const MAX_CHARTS = 4;

const ASKS = /zodiacal[\s-]*releas|releasing\s+(period|chapter|from|of)|(spirit|fortune)\s+releasing|loos(e|ing)[\s-]+(of[\s-]+)?the[\s-]+bond|\baphesis\b|\bZR\b|lib[ée]ra(tion|ci[óo]n)\s+zodiacale?/i;
const asksAboutReleasing = (...texts) => texts.some((t) => typeof t === "string" && ASKS.test(t));

// Only natal charts with a birth time and houses can be released.
function toInput(event) {
  let data = event?.event_data;
  if (typeof data === "string") { try { data = JSON.parse(data); } catch { return null; } }
  const m = String(data?.meta?.date || "").match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/);
  const { latitude: lat, longitude: lng } = data?.meta || {};
  if (!m || !Number.isFinite(lat) || !Number.isFinite(lng) || !data.houses) return null;
  return { utc: `${m[1]}T${m[2]}`, lat, lng };
}

function run(input) {
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(DIR, "venv/bin/python"), [path.join(DIR, "calculate.py")], { timeout: TIMEOUT_MS, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", reject);
    child.stdin.on("error", () => {}); // the exit code below reports the failure
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`releasing exited ${code}: ${err.trim().split("\n").pop()}`));
      try { resolve(JSON.parse(out).charts); } catch (e) { reject(e); }
    });
    child.stdin.end(JSON.stringify(input));
  });
}

const ordinal = (n) => ({ 1: "1st", 4: "4th", 7: "7th", 10: "10th" })[n];
const marks = (p) => [
  p.fromFortune === 10 ? "PEAK, 10th from Fortune" : p.fromFortune ? `angular, ${ordinal(p.fromFortune)} from Fortune` : "",
  p.loosing ? "LOOSING OF THE BOND" : "",
].filter(Boolean).join("; ");
const line = (p) => `${p.sign} ${p.start} to ${p.end}${marks(p) ? ` (${marks(p)})` : ""}`;

function describe(label, chart) {
  if (chart.error) return `### ${label}\nCould not be calculated.`;
  const parts = [`### ${label} (${chart.sect} chart, Lot of Fortune in ${chart.lots.Fortune.sign}, Lot of Spirit in ${chart.lots.Spirit.sign})`];
  for (const [lot, r] of Object.entries(chart.lots)) {
    parts.push(`#### Releasing from ${lot}, starting in ${r.startSign}${r.startSign !== r.sign ? " (moved one sign on, because both lots share a sign)" : ""}`);
    parts.push(`Active now: ${r.now.map((p, i) => p && `L${i + 1} ${line(p)}`).filter(Boolean).join(" | ") || "none"}`);
    for (const p of r.l1) {
      parts.push(`L1 ${line(p)}`);
      parts.push(`  L2: ${r.l2.filter((q) => q.start >= p.start && q.start < p.end).map(line).join(", ")}`);
    }
    parts.push(`L3 for the coming year: ${r.l3.map(line).join(", ")}`);
  }
  return parts.join("\n");
}

/** Text to add to the prompt, or "" when the question isn't about releasing. Never throws. */
async function releasingContext(events, ...texts) {
  if (!asksAboutReleasing(...texts)) return "";
  if (typeof events === "string") { try { events = JSON.parse(events); } catch { events = []; } }
  const usable = (Array.isArray(events) ? events : [events]).map((e) => ({ label: e?.label || "Chart", input: toInput(e) }))
    .filter((e) => e.input).slice(0, MAX_CHARTS);
  const unavailable = "\n\n**Zodiacal Releasing:** exact periods could not be calculated for this request. Say so, and do not state or estimate any releasing dates.";
  if (!usable.length) return unavailable;
  const now = new Date().toISOString().slice(0, 10);
  try {
    const charts = await run({ now, charts: usable.map((e) => e.input) });
    if (charts.every((c) => c.error)) throw new Error(charts[0].error);
    return `\n\n**Zodiacal Releasing (calculated; today is ${now}):**
These are exact periods using 360-day years. Use only these signs and dates for releasing, never your own. L1 are chapters of life, L2 are sub-periods, L3 are shorter still. Spirit is usually read for career and direction, Fortune for body and circumstances. The dates depend on an accurate birth time.
${charts.map((c, i) => describe(usable[i].label, c)).join("\n\n")}`;
  } catch (e) {
    console.error("Zodiacal releasing failed:", e.message);
    return unavailable;
  }
}

module.exports = { asksAboutReleasing, toInput, releasingContext, calculate: run };
