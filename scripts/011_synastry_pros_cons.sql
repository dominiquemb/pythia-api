-- 011: Quick pros and cons for each saved synastry comparison.
-- JSON text: {"pros": ["…" x4], "cons": ["…" x4]}. NULL for comparisons made before this migration.
-- Additive only: adds one nullable column.

ALTER TABLE synastry_summaries
  ADD COLUMN IF NOT EXISTS pros_cons TEXT NULL;
