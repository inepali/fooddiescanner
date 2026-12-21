// True, checkable facts about a label, worked out in code: the opening line and on-screen hook are
// built on these, and any "X is the first ingredient" claim is checked against the real label order.

export type LabelIngredient = { name: string; score: number };

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const ADDED_SUGAR = /\b(sugar|syrup|dextrose|fructose|glucose|sucrose|maltose|honey|molasses|cane juice)\b/i;
const NOT_SUGAR = /\b(sugar[- ]free|no sugar|sugar alcohols?|oxidase)\b/i;

/** How many differently named added sugars the label lists. */
export function addedSugars(ings: LabelIngredient[]): number {
  return new Set(ings.map((i) => i.name.trim().toLowerCase()).filter((n) => ADDED_SUGAR.test(n) && !NOT_SUGAR.test(n))).size;
}

const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** Facts strong enough to open a video with, strongest first. Each is 6 words at most, so it fits on the first frame. */
export function leadFacts(ings: LabelIngredient[]): string[] {
  const out: string[] = [];
  const first = ings[0];
  const short = first && first.name.trim().split(/\s+/).length <= 2;
  if (first && short && first.score < 40) out.push(`${sentenceCase(first.name.trim())} is the first ingredient`);
  const sugars = addedSugars(ings);
  if (sugars >= 3) out.push(`${sentenceCase(WORDS[sugars] ?? "many")} kinds of added sugar`);
  if (ings.length === 1) out.push("Just one ingredient");
  else if (ings.length > 1 && ings.length <= 5) out.push(`Only ${WORDS[ings.length]} ingredients`);
  if (first && short && first.score >= 60 && ings.length > 5) out.push(`${sentenceCase(first.name.trim())} is the first ingredient`);
  if (ings.length >= 20) out.push("A very long ingredient list");
  return out;
}

const FIRST_CLAIM =
  /\b(?:first|top|number one|main|biggest|primary)\s+(?:listed\s+)?ingredient\b|#\s?1\s+ingredient\b|\b(?:listed|comes|is|are)\s+first\b|\b(?:first|number one)\s+on\s+(?:the|this)\s+(?:label|list)\b|\b(?:leads|tops)\s+(?:the|this)\s+(?:label|list|ingredient list)\b/i;

/** Sentences, each keeping its trailing space, split only where a sentence really ends (not inside "site.com"). */
export function sentences(text: string): string[] {
  return text.split(/(?<=[.!?]["')\]]*\s)|(?<=\n)/).filter((s) => s.length > 0);
}

/** The first sentence that says something other than the real first ingredient comes first, or null. */
export function falseFirstClaim(text: string, firstIngredient: string | undefined): string | null {
  if (!firstIngredient) return null;
  const names = (firstIngredient.toLowerCase().match(/[\p{L}]{3,}/gu) ?? []).filter((w) => !["and", "with", "organic"].includes(w));
  if (names.length === 0) return null;
  const list = sentences(text);
  for (const [n, s] of list.entries()) {
    if (!FIRST_CLAIM.test(s)) continue;
    // "First ingredient? Sugar." puts the name in the next sentence.
    const scope = `${s} ${/\?\s*$/.test(s) ? (list[n + 1] ?? "") : ""}`.toLowerCase();
    if (!names.some((w) => scope.includes(w))) return s.trim();
  }
  return null;
}

/** Removes every sentence with a wrong "comes first" claim. */
export function dropFalseFirst(text: string, firstIngredient: string | undefined): string {
  let out = text;
  for (let bad = falseFirstClaim(out, firstIngredient); bad; bad = falseFirstClaim(out, firstIngredient)) {
    const next = out.replace(bad, "").replace(/ {2,}/g, " ").trim();
    if (next === out) break;
    out = next;
  }
  return out;
}
