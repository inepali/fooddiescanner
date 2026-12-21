-- Vertical (1080x1920) YouTube Shorts thumbnail of a scan; same idea as comparisons (0030).
alter table scans add column if not exists thumbnail_path text;
alter table scans add column if not exists thumbnail_design jsonb;
-- A Short only takes a custom thumbnail once YouTube has finished processing it:
-- null = none to send, waiting = send when processed, set = done, failed = see the scan page.
alter table social_posts add column if not exists thumbnail_state text check (thumbnail_state in ('waiting', 'set', 'failed'));
