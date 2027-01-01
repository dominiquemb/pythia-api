// How many questions a person can ask Pythia in a calendar month (UTC): one chat is one question and its answer.
const { isPlus } = require("./plus");

const FREE_CHATS = Number(process.env.FREE_CHATS_PER_MONTH || 20);
const PLUS_CHATS = Number(process.env.PLUS_CHATS_PER_MONTH || 200);

const monthOf = (now) => now.toISOString().slice(0, 7);
const resetOf = (now) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

function describe(plus, used, now) {
  const limit = plus ? PLUS_CHATS : FREE_CHATS;
  return { isPlus: plus, limit, used, left: Math.max(0, limit - used), resetsOn: resetOf(now).toISOString().slice(0, 10) };
}

async function chatStatus(db, userId, now = new Date()) {
  const plus = await isPlus(db, userId);
  const rows = await db.query("SELECT used FROM chat_usage WHERE user_id = ? AND month = ?", [userId, monthOf(now)]);
  return describe(plus, Number(rows[0]?.used ?? 0), now);
}

function limitMessage(status, now) {
  const again = resetOf(now).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  return status.isPlus
    ? `You’ve used all ${status.limit} of your chats this month. You can ask again from ${again}.`
    : `You’ve used your ${status.limit} free chats this month. Pythia Plus includes ${PLUS_CHATS} a month, or you can ask again from ${again}.`;
}

/**
 * Takes one chat before the question goes to the AI, so several sent at once can't pass the limit.
 * Returns { ok, status, message?, refund }. Call refund() when no answer reached the person.
 */
async function takeChat(db, userId, now = new Date()) {
  const month = monthOf(now);
  const limit = (await isPlus(db, userId)) ? PLUS_CHATS : FREE_CHATS;
  await db.query("INSERT IGNORE INTO chat_usage (user_id, month, used) VALUES (?, ?, 0)", [userId, month]);
  const result = await db.query(
    "UPDATE chat_usage SET used = used + 1 WHERE user_id = ? AND month = ? AND used < ?", [userId, month, limit]);
  const status = await chatStatus(db, userId, now);
  if (!result.affectedRows) return { ok: false, status, message: limitMessage(status, now), refund: async () => {} };
  let refunded = false;
  return {
    ok: true, status,
    refund: async () => {
      if (refunded) return;
      refunded = true;
      await db.query("UPDATE chat_usage SET used = used - 1 WHERE user_id = ? AND month = ? AND used > 0", [userId, month])
        .catch((e) => console.error("Could not give a chat back:", e.message));
    },
  };
}

function registerChatLimitRoutes(app, { pool, supabase }) {
  app.get("/api/chat-limit", async (req, res) => {
    try {
      const { data } = await supabase.auth.getUser(req.headers.authorization || "");
      if (!data?.user) return res.status(401).json({ error: "Please sign in again." });
      res.json(await chatStatus(pool, data.user.id));
    } catch (e) {
      console.error("Chat limit check failed:", e.message);
      res.status(500).json({ error: "Couldn't check how many chats you have left." });
    }
  });
}

module.exports = { chatStatus, takeChat, registerChatLimitRoutes, FREE_CHATS, PLUS_CHATS };
