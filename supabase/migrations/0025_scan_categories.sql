-- Two-level product categories for the public directory (/c/<slug>).
-- scans.category holds one subcategory slug from src/lib/categories.ts ("chips", "cereal"...).
-- New scans are tagged by AI right after analysis; older ones are tagged from the History page
-- ("Tag uncategorized scans"). You can change any scan's category on its page.
alter table scans add column if not exists category text;
create index if not exists scans_public_category_idx on scans (category, created_at desc) where is_public and status = 'analyzed';
