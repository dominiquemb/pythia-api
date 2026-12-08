-- 010: Optional photo for each saved chart (astro_event_data).
-- photo_url is a public Google Cloud Storage URL (bucket PHOTOS_BUCKET, default pythia_photo_url).
-- The chart a user marks as "This is me" (user_profiles.chart_event_id) supplies their profile photo.
-- Additive only: adds one nullable column.

ALTER TABLE astro_event_data
  ADD COLUMN IF NOT EXISTS photo_url VARCHAR(2048) NULL;
