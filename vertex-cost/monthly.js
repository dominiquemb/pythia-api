const { execFile } = require("node:child_process");
const path = require("node:path");
const { promisify } = require("node:util");

const exec = promisify(execFile);
const labels = { pythia: "Pythia", souvenons: "Souvenons" };
const dollars = (amount) => `$${(amount / 1e9).toFixed(7)}`;
const count = (amount, noun) => `${amount} ${noun}${amount === 1 ? "" : "s"}`;

async function monthlySummary(app, usage) {
  const { id, timestamp, total, attempts, unpriced, groundingQueries = 0 } = usage;
  try {
    const { stdout } = await exec("python3", [
      path.join(__dirname, "monthly.py"), app, id, timestamp,
      String(total ?? ""), String(attempts), String(unpriced), String(groundingQueries),
    ], { timeout: 8000, maxBuffer: 8192 });
    const { month, summaries } = JSON.parse(stdout);
    const totals = [0, 0, 0, 0, 0];
    const tracked = new Map(summaries.map(([key, ...values]) => [key, values]));
    const lines = [`Month-to-date Vertex estimates (${month}, Paris time, tracked usage)`];
    for (const [key, label] of Object.entries(labels)) {
      const values = tracked.get(key) || [0, 0, 0, 0, 0];
      values.forEach((value, index) => { totals[index] += value; });
      lines.push(`- ${label}: ${dollars(values[0])}, ${count(values[1], "request")}, ${count(values[2], "Vertex call")}`);
    }
    lines.push(`- Combined: ${dollars(totals[0])}, ${count(totals[1], "request")}, ${count(totals[2], "Vertex call")}`);
    if (totals[3]) lines.push(`Calls with unavailable cost: ${totals[3]}.`);
    if (totals[4]) {
      lines.push(`Google Search grounding: ${totals[4]} ${totals[4] === 1 ? "query" : "queries"}, up to ${dollars(totals[4] * 14_000_000)} additional outside the free allowance.`);
    }
    return lines.join("\n");
  } catch (error) {
    console.error("vertex_usage_monthly_failed", app, id, error.code || error.name);
    return "Month-to-date Vertex estimate unavailable.";
  }
}

module.exports = { monthlySummary };
