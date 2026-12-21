-- YouTube thumbnail (1280x720 JPEG in the images bucket) of a comparison, and the design it was made from
-- so it can be edited again. The design is null when you uploaded your own picture.
alter table comparisons add column if not exists thumbnail_path text;
alter table comparisons add column if not exists thumbnail_design jsonb;
