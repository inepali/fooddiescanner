-- Comparison videos can be posted too (YouTube, as a regular landscape video):
-- a post belongs to a scan or to a comparison.
alter table social_posts alter column scan_id drop not null;
alter table social_posts add column if not exists comparison_id uuid references comparisons on delete cascade;
alter table social_posts drop constraint if exists social_posts_owner_check;
alter table social_posts add constraint social_posts_owner_check check (scan_id is not null or comparison_id is not null);
create index if not exists social_posts_comparison_id_idx on social_posts (comparison_id);
