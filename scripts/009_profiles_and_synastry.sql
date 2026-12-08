-- 009: User profiles and saved synastry comparisons
--
-- user_profiles: one row per user. Opt-in public profile (is_public) used to let other
--   users compare against you. chart_event_id points at the astro_event_data row that is
--   this user's own birth chart. photo_url is reserved for profile photos (next step).
-- synastry_summaries: AI synastry summaries a user has generated, so they can revisit
--   them without spending another query. subject_a/subject_b are "event:<id>" or
--   "user:<uuid>".
--
-- Additive only: no existing table is changed.
-- user_id uses utf8mb4_general_ci to match astro_event_data.user_id, which these tables join on.

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL PRIMARY KEY,
  display_name VARCHAR(80) NOT NULL DEFAULT '',
  bio VARCHAR(500) NULL,
  looking_for VARCHAR(32) NULL,
  chart_event_id INT NULL,
  photo_url VARCHAR(2048) NULL,
  is_public TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_user_profiles_public (is_public, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS synastry_summaries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL,
  subject_a VARCHAR(64) NOT NULL,
  subject_b VARCHAR(64) NOT NULL,
  label_a VARCHAR(255) NOT NULL,
  label_b VARCHAR(255) NOT NULL,
  relationship VARCHAR(32) NOT NULL DEFAULT 'general',
  summary MEDIUMTEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_synastry_user_created (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
