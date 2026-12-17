-- TikTok growth changes (Dec 2026).
-- 1. The score is part of the hook now, so the ring shows it from the first frame by default.
--    Settings still on the old default (15 s) move to 'start'; any other choice you made is kept.
alter table settings alter column score_reveal set default 'start';
update settings set score_reveal = 'start' where score_reveal = '15';

-- 2. What each rendered video was made with (hook style, length, reveal, music, delivery...), so
--    results can be compared per variant later. Written by the render; nothing reads it yet.
alter table videos add column if not exists variant jsonb;
