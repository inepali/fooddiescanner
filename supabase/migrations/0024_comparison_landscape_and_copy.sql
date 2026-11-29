-- Comparisons: a 1920x1080 (YouTube) cut next to the vertical one, and post copy for TikTok, Instagram and YouTube.
alter table comparisons add column video_path_landscape text;
-- { tiktok: {title, description, hashtags[]}, instagram: {...}, youtube: {...} }
alter table comparisons add column social_copy jsonb;
