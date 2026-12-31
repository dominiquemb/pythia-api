const { setTimeout: wait } = require("node:timers/promises");
const { beginVertexAttempt } = require("./vertex-usage");

const busyMessage = "Pythia’s reading service is busy right now. Please try again in a moment.";

async function generateWithRetry(client, url, data, sleep = wait) {
  for (let attempt = 0; ; attempt++) {
    const finishUsage = beginVertexAttempt(url);
    try {
      const response = await client.request({ url, method: "POST", data });
      finishUsage(response.status, response.data?.usageMetadata, false);
      return response;
    } catch (error) {
      const status = error?.response?.status ?? error?.status;
      finishUsage(status, undefined, true);
      if (status !== 429) throw error;

      const retryAfter = error.response?.headers;
      const hint = retryAfter?.get?.("retry-after") ?? retryAfter?.["retry-after"];
      const seconds = Number(hint);
      const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(hint) - Date.now();
      if (attempt === 2 || delay > 5000) {
        const parts = data.contents.flatMap(content => content.parts);
        console.warn("Vertex generation capacity exhausted", {
          attempts: attempt + 1,
          textBytes: parts.reduce((bytes, part) => bytes + Buffer.byteLength(part.text ?? ""), 0),
          attachmentCount: parts.filter(part => part.inlineData).length,
          maxOutputTokens: data.generationConfig?.maxOutputTokens,
          thinkingBudget: data.generationConfig?.thinkingConfig?.thinkingBudget,
        });
        const busy = new Error(busyMessage);
        busy.status = 503;
        throw busy;
      }

      const backoff = 1000 * (2 ** attempt) + Math.random() * 500;
      await sleep(Math.max(Number.isFinite(delay) ? delay : 0, backoff));
    }
  }
}

module.exports = { generateWithRetry };
