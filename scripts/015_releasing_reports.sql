-- 015: Saved zodiacal releasing reports (Pythia Plus). Additive only.
-- report is JSON: {"summary", "lots", "keyDates", "readingSource"}.
-- Dates are plain YYYY-MM-DD text, because birth charts can predate what DATE handles well in every client.

CREATE TABLE IF NOT EXISTS releasing_reports (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL,
  event_id INT NOT NULL,
  label VARCHAR(255) NOT NULL,
  date_from CHAR(10) NOT NULL,
  date_to CHAR(10) NOT NULL,
  focus VARCHAR(16) NOT NULL DEFAULT 'both',
  report MEDIUMTEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_releasing_user_created (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
