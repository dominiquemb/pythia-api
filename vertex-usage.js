const { AsyncLocalStorage } = require("node:async_hooks");
const { randomUUID } = require("node:crypto");
const { monthlySummary } = require("./vertex-monthly");

const requests = new AsyncLocalStorage();
const recipient = process.env.PYTHIA_VERTEX_USAGE_EMAIL || "d@dominique.cc";

// Standard Gemini 2.5 Pro USD rates per million tokens.
// https://cloud.google.com/model-garden/pricing
function tokenCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function estimate(model, usage) {
  const input = tokenCount(usage?.promptTokenCount);
  if (model !== "gemini-2.5-pro" || input === null) return null;
  const cached = Math.min(input, tokenCount(usage.cachedContentTokenCount) ?? 0);
  const output = (tokenCount(usage.candidatesTokenCount) ?? 0) +
    (tokenCount(usage.thoughtsTokenCount) ?? 0);
  const [inputRate, cachedRate, outputRate] = input > 200_000
    ? [2.50, 0.25, 15] : [1.25, 0.125, 10];
  return ((input - cached) * inputRate + cached * cachedRate + output * outputRate) / 1e6;
}

async function sendUsageEmail(id, text) {
  const config = require("./keys/vertex-alert-resend.json");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `pythia-vertex-usage/${id}`,
    },
    body: JSON.stringify({ from: config.from, to: [recipient], subject: "Pythia Vertex usage", text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    const error = new Error("Vertex usage email could not be sent");
    error.code = `HTTP_${response.status}`;
    throw error;
  }
  await response.body?.cancel();
}

function report(request) {
  if (!request.ended || request.pending || request.reported || !request.calls.length) return;
  request.reported = true;
  const { id, route, status, calls } = request;
  const failures = calls.filter((call) => call.failed).length;
  const unpriced = calls.filter((call) => call.usd === null).length;
  const total = unpriced === calls.length ? null : calls.reduce((sum, call) => sum + (call.usd ?? 0), 0);
  const model = [...new Set(calls.map((call) => call.model))].join(", ");
  const timestamp = new Date().toISOString();
  const attempts = calls.length;
  const usage = { id, route, status, model, total, failures, unpriced, attempts, timestamp };
  const details = [
    `Request: ${route} (${status})`,
    `Time: ${timestamp}`,
    `Model: ${model}`,
    `Estimated Vertex spend: ${total === null ? "unavailable" : `$${total.toFixed(7)}`}`,
    `Vertex attempts: ${calls.length}. Failed: ${failures}. Unpriced: ${unpriced}.`,
  ];
  console.info("vertex_usage_request", JSON.stringify(usage));
  void monthlySummary("pythia", usage)
    .then((summary) => sendUsageEmail(id, `${details.join("\n")}\n\n${summary}`)).then(
    () => console.info("vertex_usage_mail_accepted", id),
    (error) => console.error("vertex_usage_mail_failed", id, error.code || error.name),
  );
}

function trackVertexRequest(req, res, next) {
  const request = { id: randomUUID(), pending: 0, calls: [] };
  const finish = (status) => {
    if (request.ended) return;
    request.ended = true;
    const route = typeof req.route?.path === "string" ? req.route.path : "(unmatched route)";
    request.route = `${req.method} ${route}`;
    request.status = status;
    report(request);
  };
  res.once("finish", () => finish(res.statusCode));
  res.once("close", () => finish("disconnected"));
  requests.run(request, next);
}

function beginVertexAttempt(url) {
  const request = requests.getStore();
  if (!request || request.ended) return () => {};
  const model = /\/models\/([\w.-]+):generateContent$/.exec(url)?.[1] || "unknown";
  request.pending++;
  return (status, usage, failed) => {
    const usd = !failed ? estimate(model, usage) : status >= 400 && status < 500 ? 0 : null;
    request.calls.push({ model, usd, failed });
    request.pending--;
    report(request);
  };
}

module.exports = { beginVertexAttempt, trackVertexRequest };
