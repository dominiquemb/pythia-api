-- 017: How many chats each person has used in a calendar month (UTC). Additive only.
-- month is 'YYYY-MM'. Only answered questions count; see chat-limit.js for the limits.

CREATE TABLE IF NOT EXISTS chat_usage (
  user_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL,
  month CHAR(7) NOT NULL,
  used INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, month)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
