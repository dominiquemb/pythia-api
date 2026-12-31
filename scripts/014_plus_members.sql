-- 014: Pythia Plus members. Additive only.
-- One row per user and source, so ending one subscription never removes access from another.
-- source: 'manual' (given by hand), 'stripe' (website) or 'apple' (iPhone app).
-- active_until is in UTC; NULL means no end date.

CREATE TABLE IF NOT EXISTS plus_members (
  user_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL,
  source VARCHAR(16) NOT NULL,
  external_id VARCHAR(255) NULL,
  active_until DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, source),
  UNIQUE KEY uq_plus_external (source, external_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
