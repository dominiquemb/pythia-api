const { setTimeout: wait } = require("node:timers/promises");

const busyMessage = "Pythia’s reading service is busy right now. Please try again in a moment.";

async function generateWithRetry(client, url, data, sleep = wait) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await client.request({ url, method: "POST", data });
    } catch (error) {
      if ((error?.response?.status ?? error?.status) !== 429) throw error;

      const retryAfter = error.response?.headers;
      const hint = retryAfter?.get?.("retry-after") ?? retryAfter?.["retry-after"];
      const seconds = Number(hint);
      const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(hint) - Date.now();
      if (attempt === 2 || delay > 5000) {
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
