-- 016: Saved personal horoscopes for a calendar year (Pythia Plus). Additive only.
-- report is JSON: {"summary", "openings", "tests", "readingSource"}.

CREATE TABLE IF NOT EXISTS horoscope_reports (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL,
  event_id INT NOT NULL,
  label VARCHAR(255) NOT NULL,
  year SMALLINT NOT NULL,
  report MEDIUMTEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_horoscope_user_created (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
