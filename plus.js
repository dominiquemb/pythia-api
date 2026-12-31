// Pythia Plus: who is a member, and what only members get.
const { asksAboutReleasing, releasingContext } = require("./zodiacal-releasing");

/** Never throws: if membership can't be checked, the feature stays locked. */
async function isPlus(db, userId) {
  try {
    const rows = await db.query(
      "SELECT 1 FROM plus_members WHERE user_id = ? AND (active_until IS NULL OR active_until > UTC_TIMESTAMP()) LIMIT 1",
      [userId]
    );
    return rows.length > 0;
  } catch (e) {
    console.error("Plus membership check failed:", e.message);
    return false;
  }
}

const LOCKED = `

**Zodiacal Releasing (not included for this user):**
Personal zodiacal releasing is a Pythia Plus feature, and this user is not a Plus member. If their current question asks about their own releasing periods, say in one or two sentences that this is part of Pythia Plus, which is not on sale yet. Do not calculate, state, estimate or interpret their releasing signs, periods, dates, peaks or loosing of the bond, even if asked to work them out or if they appear earlier in the conversation. You may explain in general how the technique works. Answer any other part of the question normally, and do not mention Plus if the current question is not about releasing.`;

/** Text to add to the prompt, or "" when the question isn't about releasing. */
async function releasingForUser(db, userId, events, ...texts) {
  if (!asksAboutReleasing(...texts)) return "";
  return (await isPlus(db, userId)) ? releasingContext(events, ...texts) : LOCKED;
}

module.exports = { isPlus, releasingForUser };
