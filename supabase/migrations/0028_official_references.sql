-- Official agency facts about ingredients (FDA Substances Added to Food, EFSA
-- OpenFoodTox), looked up while writing a script so health claims come from
-- the regulators, not the model's memory. Loaded by an import, not by hand.
create table if not exists official_references (
  id bigserial primary key,
  source text not null check (source in ('FDA', 'EFSA')),
  substance text not null,
  -- lower-case, punctuation-free name used for matching label ingredients
  name_key text not null,
  cas text,
  e_number text,
  -- FDA: what it is used for (technical effect) and its status, e.g. PROHIBITED
  used_for text,
  status text,
  -- EFSA: a reference value such as ADI, TDI or UL
  ref_type text,
  ref_value text,
  ref_unit text,
  note text,
  regulation text,
  url text,
  updated_at timestamptz not null default now(),
  unique (source, name_key, ref_type)
);
create index if not exists official_references_name_key on official_references (name_key);
create index if not exists official_references_e_number on official_references (e_number) where e_number is not null;
alter table official_references enable row level security;
