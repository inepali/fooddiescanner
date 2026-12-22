import type { SupabaseClient } from "@supabase/supabase-js";

// Official agency facts (FDA, EFSA) for the ingredients on a label.
// Rows come from the official_references table (migration 0028).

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

export type Agency = OfficialRef["source"];

/** One agency's fact about one label ingredient, in words that can go straight into a prompt or on screen. */
export type OfficialFact = {
  ingredient: string;
  agency: Agency;
  text: string;
  /** Worth saying out loud (a daily limit, a safety opinion, a prohibition). A plain "approved" or "GRAS" listing is not. */
  useful: boolean;
};

/** What the lookup returned, saved with the script. `ok: false` means the lookup failed, not that nothing matched. */
export type OfficialCheck = { ok: boolean; facts: OfficialFact[] };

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

// Words around an ingredient that don't change what the substance is. "Hydrogenated" and "modified" do, so they stay.
const LEAD = /^(?:(?:contains )?(?:less than )?\d+ (?:percent )?(?:or less )?(?:of )?(?:the following )?|and |organic |certified |non gmo |pure |refined |granulated |kosher |unbleached |expeller pressed |cold pressed )+/;
const TAIL = / (?:(?:added |used )?(?:as a |as an |as |for |to )(?:preservative|preserve freshness|protect flavor|maintain freshness|retain freshness|promote color retention|color|freshness|emulsifier|thickener)s?)$/;

/** US label names → the names the FDA and EFSA lists use for the same substance. */
const ALIASES: Record<string, string[]> = {
  sugar: ["sucrose"],
  "cane sugar": ["sucrose"],
  "sea salt": ["salt"],
  "soy lecithin": ["lecithin"],
  "soya lecithin": ["lecithin"],
  "soybean lecithin": ["lecithin"],
  "sunflower lecithin": ["lecithin"],
  glycerine: ["glycerin"],
  "vegetable glycerin": ["glycerin"],
  cornstarch: ["corn starch"],
  "modified food starch": ["food starch modified"],
  "modified corn starch": ["food starch modified"],
  "modified cornstarch": ["food starch modified"],
  "modified tapioca starch": ["food starch modified"],
  "modified potato starch": ["food starch modified"],
  "reduced iron": ["iron elemental"],
  "thiamin mononitrate": ["thiamine mononitrate"],
  "thiamin hydrochloride": ["thiamine hydrochloride"],
  "d calcium pantothenate": ["calcium d pantothenate"],
  "dl alpha tocopheryl acetate": ["alpha tocopheryl acetate"],
  "vitamin e acetate": ["alpha tocopheryl acetate"],
  datem: ["diacetyl tartaric acid glycerides"],
  msg: ["monosodium glutamate"],
  bha: ["butylated hydroxyanisole"],
  bht: ["butylated hydroxytoluene"],
  tbhq: ["tertiary butyl hydroquinone"],
  pgpr: ["polyglycerol polyricinoleate"],
  "sodium stearoyl lactylate": ["sodium stearoyl 2 lactylate"],
  "stevia leaf extract": ["steviol glycosides"],
  "stevia extract": ["steviol glycosides"],
  "rebaudioside a": ["steviol glycosides"],
  "reb a": ["steviol glycosides"],
  "reb m": ["steviol glycosides"],
};

/** US color numbers → the FDA key and the name EFSA assessed the same dye under. */
// Red 3 has no FDA key on purpose: FDA revoked its food approval in January 2025, but the list we loaded still says "approved".
const DYES: Record<string, string[]> = {
  "red 3": ["erythrosine b"],
  "red 40": ["red 40", "allura red ac"],
  "yellow 5": ["yellow 5", "tartrazine"],
  "yellow 6": ["yellow 6", "sunset yellow fcf"],
  "blue 1": ["blue 1", "brilliant blue fcf"],
  "blue 2": ["blue 2", "ci food blue 1"],
};
const DYE = /^(?:fd ?(?:and )?c )?(red|yellow|blue)(?: dye)?(?: no| number)? (\d{1,2})(?: aluminum)?(?: lake)?$/;

/** Every key one name may be stored under. */
function keysFor(name: string): string[] {
  const key = nameKey(name);
  if (!key) return [];
  const plain = key.replace(LEAD, "").replace(TAIL, "").trim();
  const dye = plain.match(DYE);
  const dyeKeys = dye ? DYES[`${dye[1]} ${dye[2]}`] : undefined;
  if (dyeKeys) return dyeKeys;
  return [key, plain, ...(ALIASES[plain] ?? [])].filter(Boolean);
}

/** Every key a label ingredient may be stored under: whole name, the names inside brackets, and the agencies' own names for them. */
export function candidateKeys(name: string): string[] {
  const keys = new Set<string>(keysFor(name));
  for (const m of name.matchAll(/\(([^)]*)\)/g)) for (const part of m[1].split(/[,;]/)) for (const k of keysFor(part)) keys.add(k);
  return [...keys];
}

/** Above this many mg per kg of body weight, nobody gets near the limit from food, so saying it would only alarm people. */
const MAX_TELLING_ADI = 40;
const ADULT_KG = 70;
/** Vitamins and plant pigments EFSA capped as colors. On a label they are nearly always there as nutrients, so a limit would mislead. */
const NUTRIENT = /\b(riboflavin|lycopene|lutein|carotene|boric acid)\b/i;

const year = (r: OfficialRef) => Number(r.note?.match(/\b(?:19|20)\d{2}\b/)?.[0] ?? 0);

/** EFSA's fact in plain words, or null when the row can't be stated safely. */
function efsaFact(r: OfficialRef): { text: string; useful: boolean } | null {
  if (r.ref_type === "OPINION") return r.note ? { text: `EFSA on ${r.substance}: ${r.note}`, useful: true } : null;
  // Only additive limits. The vitamin and mineral rows (UL, PRI, AR, AI) mix age groups without saying which,
  // and TDI/TWI rows are about contaminants, so neither can be read out as a limit for the viewer.
  if (r.ref_type !== "ADI" || r.ref_unit !== "mg/kg bw/day") return null;
  const value = Number(r.ref_value?.replace(/^<=\s*/, "") || NaN);
  if (!Number.isFinite(value) || value <= 0) return null;
  const adult = Number((value * ADULT_KG).toPrecision(3));
  return {
    text: `EFSA set an acceptable daily intake for ${r.substance} of ${value} mg per kg of body weight, about ${adult.toLocaleString("en-US")} mg a day for a 70 kg (154 lb) adult${year(r) ? ` (${year(r)})` : ""}`,
    useful: value <= MAX_TELLING_ADI && !NUTRIENT.test(r.substance),
  };
}

function fdaFact(r: OfficialRef): { text: string; useful: boolean } | null {
  // FEMA is an industry panel and only judges use as a flavoring: not an FDA finding, so never told as one.
  if (r.status && /FEMA/.test(r.status)) return null;
  const strong = /^(PROHIBITED|DELISTED)$/.test(r.status ?? "");
  const bits = [r.status && `status: ${r.status}`, !strong && r.used_for && `used for: ${r.used_for}`].filter(Boolean);
  return bits.length ? { text: `FDA lists ${r.substance} (${bits.join("; ")})`, useful: strong } : null;
}

/** The facts for each ingredient, in the order given. An ingredient gets at most one fact per substance and agency. */
export function officialFacts(ingredients: string[], rows: OfficialRef[]): OfficialFact[] {
  const out: OfficialFact[] = [];
  const seen = new Set<string>();
  for (const ing of ingredients) {
    const keys = new Set(candidateKeys(ing));
    const es = new Set(eNumbers(ing));
    const byName = rows.filter((r) => keys.has(r.name_key));
    // One E-number stored under two different substances is a data mix-up or a family of additives: don't guess which.
    const byE = [...es].flatMap((e) => {
      const hits = rows.filter((r) => r.e_number?.toUpperCase() === e);
      return new Set(hits.map((r) => r.substance)).size === 1 ? hits : [];
    });
    // Newest first, so an older opinion on the same substance never wins.
    const hits = [...byName, ...byE].sort((a, b) => year(b) - year(a));
    for (const r of hits) {
      const id = `${r.source}|${r.substance.toLowerCase()}`;
      if (seen.has(id)) continue;
      const fact = r.source === "FDA" ? fdaFact(r) : efsaFact(r);
      if (!fact) continue;
      seen.add(id);
      out.push({ ingredient: ing, agency: r.source, ...fact });
    }
  }
  return out;
}

/**
 * The few facts a script gets: useful ones first, then plain listings of the featured ingredients.
 * `featured` is the ingredients the video explains, most important first.
 */
export function pickFacts(all: OfficialFact[], featured: string[], max = 8): OfficialFact[] {
  const rank = (f: OfficialFact) => {
    const at = featured.indexOf(f.ingredient);
    return at < 0 ? featured.length : at;
  };
  return all
    .filter((f) => f.useful || featured.includes(f.ingredient))
    .sort((a, b) => Number(b.useful) - Number(a.useful) || rank(a) - rank(b))
    .slice(0, max);
}

const SAYS: Record<Agency, RegExp> = {
  FDA: /\bF\.?D\.?A\b|Food and Drug Administration/i,
  EFSA: /\bEFSA\b|\bEurope(?:an|['’]s)?(?: Union)?(?:['’]s)? food[- ]safety\b/i,
};

export function saysAgency(text: string, agency?: Agency): boolean {
  return agency ? SAYS[agency].test(text) : SAYS.FDA.test(text) || SAYS.EFSA.test(text);
}

/** The fact a script had to name but didn't, or null. Any useful fact's agency counts. */
export function missingFact(text: string, facts: OfficialFact[] | undefined): OfficialFact | null {
  const useful = (facts ?? []).filter((f) => f.useful);
  return useful.length === 0 || useful.some((f) => saysAgency(text, f.agency)) ? null : useful[0];
}

/** Reads a saved check back from a script's JSON. */
export function parseOfficialCheck(v: unknown): OfficialCheck | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.ok !== "boolean" || !Array.isArray(o.facts)) return undefined;
  const facts = o.facts.slice(0, 40).flatMap((x): OfficialFact[] => {
    const f = (typeof x === "object" && x !== null ? x : {}) as Record<string, unknown>;
    if (typeof f.ingredient !== "string" || typeof f.text !== "string" || (f.agency !== "FDA" && f.agency !== "EFSA")) return [];
    return [{ ingredient: f.ingredient, agency: f.agency, text: f.text, useful: f.useful === true }];
  });
  return { ok: o.ok, facts };
}

/** Looks every label ingredient up. A failed lookup never blocks the script, but it is reported (`ok: false`). */
export async function fetchOfficialFacts(db: SupabaseClient, ingredients: string[]): Promise<OfficialCheck> {
  const keys = [...new Set(ingredients.flatMap(candidateKeys))];
  const es = [...new Set(ingredients.flatMap(eNumbers))];
  const cols = "source, substance, name_key, e_number, used_for, status, ref_type, ref_value, ref_unit, note";
  // Small batches keep the request URL short on long labels.
  const batches: { column: "name_key" | "e_number"; values: string[] }[] = [];
  for (let i = 0; i < keys.length; i += 80) batches.push({ column: "name_key", values: keys.slice(i, i + 80) });
  if (es.length) batches.push({ column: "e_number", values: es });
  try {
    const results = await Promise.all(batches.map((b) => db.from("official_references").select(cols).in(b.column, b.values).limit(1000)));
    const failed = results.find((r) => r.error);
    if (failed?.error) throw new Error(failed.error.message);
    return { ok: true, facts: officialFacts(ingredients, results.flatMap((r) => (r.data ?? []) as OfficialRef[])) };
  } catch (err) {
    console.error("Official reference lookup failed:", err instanceof Error ? err.message : err);
    return { ok: false, facts: [] };
  }
}
