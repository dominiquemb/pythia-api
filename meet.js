// "Meet people": discovery, direct messages, blocking and reporting.
//
// Routes (all need a Supabase JWT in the Authorization header):
//   GET    /api/meet/discover?q=&lookingFor=&sign=   public profiles (not you, not blocked either way)
//   GET    /api/meet/conversations                   your threads, newest first, with unread counts
//   GET    /api/meet/messages/:userId?after=         the thread with one person (marks theirs read)
//   POST   /api/meet/messages/:userId                send { body }
//   GET    /api/meet/unread                          { unread } total
//   GET    /api/meet/blocks                          people you blocked
//   POST   /api/meet/blocks/:userId                  block (their messages and profile vanish for you)
//   DELETE /api/meet/blocks/:userId                  unblock
//   POST   /api/meet/reports                         report { userId, messageId?, reason, details? }
//
// Rules: you need a public profile (display name + birth chart) to message; the other
// person must have a public profile or have already messaged you; blocked pairs can't message.
// Meet is 18+: age comes from the birth date on each person's own chart. Under-18 or unknown
// ages can't browse, appear in Discover or send messages.

const { bigThree, isAdultChart } = require("./synastry");

const LOOKING_FOR = ["friends", "dating", "networking", "anything"];
const SIGNS = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
const REASONS = ["spam", "harassment", "inappropriate", "fake", "underage", "other"];
const MAX_BODY = 2000;
const PER_MINUTE = 12;
const NEW_PEOPLE_PER_DAY = 25;

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function parseChart(value) {
  if (!value) return null;
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return null; }
}

function registerMeetRoutes(app, { pool, supabase }) {
  async function authenticate(req, res) {
    const { authorization } = req.headers;
    if (!authorization) { res.status(401).json({ error: "Missing JWT token" }); return null; }
    const verified = await supabase.auth.getUser(authorization);
    const userId = verified?.data?.user?.id;
    if (!userId) { res.status(401).json({ error: "Invalid JWT token" }); return null; }
    return userId;
  }

  function handle(fn) {
    return async (req, res) => {
      let conn;
      try {
        const userId = await authenticate(req, res);
        if (!userId) return;
        conn = await pool.getConnection();
        await fn(req, res, { userId, conn });
      } catch (err) {
        if (err.status) return res.status(err.status).json({ error: err.message });
        console.error(`${req.method} ${req.path} error:`, err.message);
        res.status(500).json({ error: "Something went wrong. Please try again." });
      } finally {
        if (conn) conn.release();
      }
    };
  }

  const card = (row) => ({
    userId: row.user_id,
    displayName: row.display_name || "Pythia user",
    bio: row.bio || null,
    lookingFor: row.looking_for || null,
    photoUrl: row.photo_url || null,
    signs: bigThree(parseChart(row.event_data)),
  });

  const PROFILE_SQL = `SELECT p.user_id, p.display_name, p.bio, p.looking_for, p.is_public, e.event_data, e.photo_url
      FROM user_profiles p
      LEFT JOIN astro_event_data e ON e.event_id = p.chart_event_id AND e.user_id = p.user_id`;

  const ADULTS_ONLY = "Meet is for people 18 and over. Your profile's birth chart needs to show you're 18 or older.";

  async function chartOf(conn, userId) {
    const rows = await conn.query(
      `SELECT e.event_data FROM user_profiles p
         JOIN astro_event_data e ON e.event_id = p.chart_event_id AND e.user_id = p.user_id
        WHERE p.user_id = ?`, [userId]
    );
    return rows.length ? parseChart(rows[0].event_data) : null;
  }

  async function isAdult(conn, userId) {
    return isAdultChart(await chartOf(conn, userId));
  }

  async function isBlocked(conn, a, b) {
    const rows = await conn.query(
      "SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1",
      [a, b, b, a]
    );
    return rows.length > 0;
  }

  const otherId = (req) => {
    const id = String(req.params.userId || "");
    if (!id || id.length > 100) throw httpError(400, "Invalid person.");
    return id;
  };

  app.get("/api/meet/discover", handle(async (req, res, { userId, conn }) => {
    if (!(await isAdult(conn, userId))) throw httpError(403, ADULTS_ONLY);
    const params = [userId, userId, userId];
    let filter = "";
    const lookingFor = LOOKING_FOR.includes(req.query.lookingFor) ? req.query.lookingFor : null;
    if (lookingFor) { filter += " AND p.looking_for = ?"; params.push(lookingFor); }
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
    if (q) { filter += " AND (p.display_name LIKE ? OR p.bio LIKE ?)"; const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`; params.push(like, like); }
    const rows = await conn.query(
      `${PROFILE_SQL}
        WHERE p.is_public = 1 AND p.chart_event_id IS NOT NULL AND p.user_id <> ?
          AND p.user_id NOT IN (SELECT blocked_id FROM user_blocks WHERE blocker_id = ?)
          AND p.user_id NOT IN (SELECT blocker_id FROM user_blocks WHERE blocked_id = ?)${filter}
        ORDER BY p.updated_at DESC LIMIT 200`,
      params
    );
    let cards = rows.filter((r) => isAdultChart(parseChart(r.event_data))).map(card);
    const sign = SIGNS.includes(req.query.sign) ? req.query.sign : null;
    if (sign) cards = cards.filter((c) => c.signs.sun === sign || c.signs.moon === sign || c.signs.rising === sign);
    res.json(cards.slice(0, 100));
  }));

  app.get("/api/meet/conversations", handle(async (req, res, { userId, conn }) => {
    const rows = await conn.query(
      `SELECT m.*, IF(m.sender_id = ?, m.recipient_id, m.sender_id) AS other_id
         FROM direct_messages m
         JOIN (SELECT MAX(id) AS id FROM direct_messages WHERE sender_id = ? OR recipient_id = ?
                GROUP BY IF(sender_id = ?, recipient_id, sender_id)) last ON last.id = m.id
        WHERE IF(m.sender_id = ?, m.recipient_id, m.sender_id) NOT IN (SELECT blocked_id FROM user_blocks WHERE blocker_id = ?)
          AND IF(m.sender_id = ?, m.recipient_id, m.sender_id) NOT IN (SELECT blocker_id FROM user_blocks WHERE blocked_id = ?)
        ORDER BY m.id DESC LIMIT 100`,
      Array(8).fill(userId)
    );
    if (!rows.length) return res.json([]);
    const ids = rows.map((r) => r.other_id);
    const marks = ids.map(() => "?").join(",");
    const profiles = await conn.query(`${PROFILE_SQL} WHERE p.user_id IN (${marks})`, ids);
    const byId = new Map(profiles.map((p) => [p.user_id, p]));
    const unread = await conn.query(
      `SELECT sender_id, COUNT(*) AS n FROM direct_messages WHERE recipient_id = ? AND read_at IS NULL AND sender_id IN (${marks}) GROUP BY sender_id`,
      [userId, ...ids]
    );
    const unreadBy = new Map(unread.map((u) => [u.sender_id, Number(u.n)]));
    res.json(rows.map((r) => {
      const p = byId.get(r.other_id);
      return {
        person: p ? { ...card(p), isPublic: !!p.is_public } : { userId: r.other_id, displayName: "Pythia user", signs: { sun: null, moon: null, rising: null }, photoUrl: null },
        lastMessage: { id: Number(r.id), body: r.body, fromMe: r.sender_id === userId, createdAt: r.created_at },
        unread: unreadBy.get(r.other_id) || 0,
      };
    }));
  }));

  app.get("/api/meet/unread", handle(async (req, res, { userId, conn }) => {
    const rows = await conn.query(
      `SELECT COUNT(*) AS n FROM direct_messages m WHERE m.recipient_id = ? AND m.read_at IS NULL
         AND m.sender_id NOT IN (SELECT blocked_id FROM user_blocks WHERE blocker_id = ?)
         AND m.sender_id NOT IN (SELECT blocker_id FROM user_blocks WHERE blocked_id = ?)`,
      [userId, userId, userId]
    );
    res.json({ unread: Number(rows[0].n) });
  }));

  app.get("/api/meet/messages/:userId", handle(async (req, res, { userId, conn }) => {
    const other = otherId(req);
    if (await isBlocked(conn, userId, other)) throw httpError(404, "This conversation isn't available.");
    const after = Number(req.query.after) || 0;
    const rows = await conn.query(
      `SELECT id, sender_id, body, created_at FROM direct_messages
        WHERE id > ? AND ((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?))
        ORDER BY id DESC LIMIT 200`,
      [after, userId, other, other, userId]
    );
    await conn.query(
      "UPDATE direct_messages SET read_at = NOW() WHERE recipient_id = ? AND sender_id = ? AND read_at IS NULL",
      [userId, other]
    );
    const profile = (await conn.query(`${PROFILE_SQL} WHERE p.user_id = ?`, [other]))[0];
    res.json({
      person: profile ? { ...card(profile), isPublic: !!profile.is_public } : { userId: other, displayName: "Pythia user", signs: { sun: null, moon: null, rising: null }, photoUrl: null },
      messages: rows.reverse().map((r) => ({ id: Number(r.id), fromMe: r.sender_id === userId, body: r.body, createdAt: r.created_at })),
    });
  }));

  app.post("/api/meet/messages/:userId", handle(async (req, res, { userId, conn }) => {
    const other = otherId(req);
    if (other === userId) throw httpError(400, "You can't message yourself.");
    const body = String(req.body?.body ?? "").replace(/\r\n/g, "\n").trim();
    if (!body) throw httpError(400, "Write a message first.");
    if (body.length > MAX_BODY) throw httpError(400, `Messages can be up to ${MAX_BODY} characters.`);
    if (await isBlocked(conn, userId, other)) throw httpError(403, "You can't message this person.");

    const me = (await conn.query("SELECT is_public, display_name, chart_event_id FROM user_profiles WHERE user_id = ?", [userId]))[0];
    if (!me || !me.is_public || !me.display_name || !me.chart_event_id) {
      throw httpError(403, "Make your profile public (display name and birth chart) before messaging people.");
    }
    if (!(await isAdult(conn, userId))) throw httpError(403, ADULTS_ONLY);
    if (!(await isAdult(conn, other))) throw httpError(404, "That person isn't available.");
    const them = (await conn.query("SELECT is_public FROM user_profiles WHERE user_id = ?", [other]))[0];
    const history = await conn.query(
      "SELECT 1 FROM direct_messages WHERE sender_id = ? AND recipient_id = ? LIMIT 1", [other, userId]
    );
    if (!history.length && (!them || !them.is_public)) throw httpError(404, "That person isn't available.");

    const recent = await conn.query(
      "SELECT COUNT(*) AS n FROM direct_messages WHERE sender_id = ? AND created_at > NOW() - INTERVAL 1 MINUTE", [userId]
    );
    if (Number(recent[0].n) >= PER_MINUTE) throw httpError(429, "You're sending messages too fast. Wait a moment.");
    const contacted = await conn.query(
      `SELECT COUNT(DISTINCT recipient_id) AS n FROM direct_messages WHERE sender_id = ? AND created_at > NOW() - INTERVAL 1 DAY
         AND recipient_id NOT IN (SELECT DISTINCT sender_id FROM direct_messages WHERE recipient_id = ?)`,
      [userId, userId]
    );
    const known = await conn.query("SELECT 1 FROM direct_messages WHERE sender_id = ? AND recipient_id = ? LIMIT 1", [userId, other]);
    if (!known.length && !history.length && Number(contacted[0].n) >= NEW_PEOPLE_PER_DAY) {
      throw httpError(429, "You've reached today's limit for starting new conversations.");
    }

    const result = await conn.query("INSERT INTO direct_messages (sender_id, recipient_id, body) VALUES (?, ?, ?)", [userId, other, body]);
    res.json({ id: Number(result.insertId), fromMe: true, body, createdAt: new Date().toISOString() });
  }));

  app.get("/api/meet/blocks", handle(async (req, res, { userId, conn }) => {
    const rows = await conn.query(
      `SELECT b.blocked_id AS user_id, p.display_name FROM user_blocks b
         LEFT JOIN user_profiles p ON p.user_id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC`,
      [userId]
    );
    res.json(rows.map((r) => ({ userId: r.user_id, displayName: r.display_name || "Pythia user" })));
  }));

  app.post("/api/meet/blocks/:userId", handle(async (req, res, { userId, conn }) => {
    const other = otherId(req);
    if (other === userId) throw httpError(400, "You can't block yourself.");
    await conn.query("INSERT IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)", [userId, other]);
    res.json({ success: true });
  }));

  app.delete("/api/meet/blocks/:userId", handle(async (req, res, { userId, conn }) => {
    await conn.query("DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?", [userId, otherId(req)]);
    res.json({ success: true });
  }));

  app.post("/api/meet/reports", handle(async (req, res, { userId, conn }) => {
    const reported = String(req.body?.userId || "");
    const reason = REASONS.includes(req.body?.reason) ? req.body.reason : null;
    if (!reported || reported === userId || !reason) throw httpError(400, "Choose a person and a reason.");
    const details = req.body?.details ? String(req.body.details).trim().slice(0, 500) : null;
    let messageId = null;
    if (req.body?.messageId) {
      const m = await conn.query(
        "SELECT id FROM direct_messages WHERE id = ? AND sender_id = ? AND recipient_id = ?", [Number(req.body.messageId), reported, userId]
      );
      messageId = m.length ? Number(m[0].id) : null;
    }
    await conn.query(
      "INSERT INTO user_reports (reporter_id, reported_id, message_id, reason, details) VALUES (?, ?, ?, ?, ?)",
      [userId, reported, messageId, reason, details]
    );
    // Reporting also blocks, so the reporter stops seeing them straight away.
    await conn.query("INSERT IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)", [userId, reported]);
    console.log(`REPORT: user ${userId} reported ${reported} (${reason}) message=${messageId}`);
    res.json({ success: true });
  }));
}

module.exports = { registerMeetRoutes };
