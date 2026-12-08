-- 012: Public share links for synastry comparisons.
-- share_token: random URL-safe code for https://pythia-astrology.com/s/<token>; NULL = not shared.
-- share_snapshot: JSON with only what the public page shows: labels, photos and planet/house
--   longitudes for the bi-wheel (no birth dates, times or places).
-- Additive only: adds three nullable columns and a unique index.

ALTER TABLE synastry_summaries
  ADD COLUMN IF NOT EXISTS share_token VARCHAR(32) NULL,
  ADD COLUMN IF NOT EXISTS share_snapshot MEDIUMTEXT NULL,
  ADD COLUMN IF NOT EXISTS shared_at TIMESTAMP NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_synastry_share_token ON synastry_summaries (share_token);
