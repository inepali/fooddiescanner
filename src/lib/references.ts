import type { SupabaseClient } from "@supabase/supabase-js";

// Official agency facts (FDA, EFSA) for the ingredients on a label.
// Rows come from the official_references table (migration 0027).

export type OfficialRef = {
  source: "FDA" | "EFSA";
  substance: string;
  name_key: string;
  e_number: string | null;
  used_for: string | null;
  status: string | null;
  ref_type: string | null;
  ref_value: string | null;
  ref_unit: string | null;
  note: string | null;
};

/** Matching key: lower case, bracketed text and punctuation removed, spaces collapsed. */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** E-numbers written on the label, e.g. "E621", "E 150d" or "INS 330" → "E621", "E150D", "E330". */
export function eNumbers(name: string): string[] {
  const out = new Set<string>();
  for (const m of name.matchAll(/\b(?:E|INS)\s?-?(\d{3,4}[a-z]?)\b/gi)) out.add(`E${m[1].toUpperCase()}`);
  return [...out];
}

/** Every key a label ingredient may be stored under: whole name, the name inside brackets, the name without them. */
export function candidateKeys(name: string): string[] {
  const keys = new Set<string>([nameKey(name)]);
  for (const m of name.matchAll(/\(([^)]*)\)/g)) for (const part of m[1].split(/[,;]/)) keys.add(nameKey(part));
  keys.delete("");
  return [...keys];
}

/** Plain-text facts for the prompt, one line per ingredient that has an official entry. */
export function referenceFacts(ingredients: string[], rows: OfficialRef[], max = 8): string[] {
  const lines: string[] = [];
  for (const ing of ingredients) {
    const keys = new Set(candidateKeys(ing));
    const es = new Set(eNumbers(ing));
    const hits = rows.filter((r) => keys.has(r.name_key) || (r.e_number && es.has(r.e_number.toUpperCase())));
    if (!hits.length) continue;
    const parts: string[] = [];
    for (const r of hits) {
      if (r.source === "FDA") {
        const bits = [r.status && `status: ${r.status}`, r.used_for && `used for: ${r.used_for}`].filter(Boolean);
        if (bits.length) parts.push(`FDA lists ${r.substance} (${bits.join("; ")})`);
      } else if (r.ref_type && r.ref_value) {
        parts.push(`EFSA set ${r.ref_type} for ${r.substance} at ${r.ref_value}${r.ref_unit ? ` ${r.ref_unit}` : ""}${r.note ? ` (${r.note})` : ""}`);
      } else if (r.note) {
        parts.push(`EFSA on ${r.substance}: ${r.note}`);
      }
    }
    if (parts.length) lines.push(`${ing}: ${[...new Set(parts)].join(". ")}.`);
    if (lines.length >= max) break;
  }
  return lines;
}

/** Looks the label's ingredients up; returns [] when the table is empty or the lookup fails. */
export async function fetchReferenceFacts(db: SupabaseClient, ingredients: string[]): Promise<string[]> {
  const keys = [...new Set(ingredients.flatMap(candidateKeys))].slice(0, 200);
  const es = [...new Set(ingredients.flatMap(eNumbers))];
  if (!keys.length && !es.length) return [];
  const cols = "source, substance, name_key, e_number, used_for, status, ref_type, ref_value, ref_unit, note";
  try {
    const [byName, byE] = await Promise.all([
      keys.length ? db.from("official_references").select(cols).in("name_key", keys).limit(400) : { data: [] },
      es.length ? db.from("official_references").select(cols).in("e_number", es).limit(200) : { data: [] },
    ]);
    const rows = [...((byName.data ?? []) as OfficialRef[]), ...((byE.data ?? []) as OfficialRef[])];
    return referenceFacts(ingredients, rows);
  } catch {
    return [];
  }
}
