// The daily allowance for readings written by AI, shared by comparisons and releasing reports.
function createAiQuota(limit, exceeded) {
  return {
    async check(conn, userId) {
      const rows = await conn.query(
        "SELECT queries_today FROM user_query_stats WHERE user_id = ? AND DATE(last_query_timestamp) = CURRENT_DATE",
        [userId]
      );
      if (Number(rows[0]?.queries_today ?? 0) >= limit) throw exceeded();
    },
    async charge(conn, userId) {
      await conn.query(
        "INSERT INTO user_query_stats (user_id, queries_today, last_query_timestamp) VALUES (?, 0, NOW()) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)",
        [userId]
      );
      const result = await conn.query(
        `UPDATE user_query_stats
         SET queries_today = IF(DATE(last_query_timestamp) = CURRENT_DATE, queries_today + 1, 1),
             last_query_timestamp = NOW()
       WHERE user_id = ? AND (DATE(last_query_timestamp) <> CURRENT_DATE OR queries_today < ?)`,
        [userId, limit]
      );
      if (!result.affectedRows) throw exceeded();
    },
  };
}

module.exports = { createAiQuota };
