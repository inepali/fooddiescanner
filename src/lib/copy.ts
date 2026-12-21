import { generateText } from "./llm.ts";
import { dropFalseFirst, falseFirstClaim } from "./label-facts.ts";
import { CAPTION_DISCLAIMER_SHORT, VIDEO_DISCLAIMER } from "./disclaimer.ts";

// TikTok / Instagram / YouTube titles, descriptions and hashtags for a scanned product.

export type SocialCopy = { title: string; description: string; hashtags: string[] };
export type CopyResult = { tiktok: SocialCopy; instagram: SocialCopy; youtube: SocialCopy };

/** Hashtag limits per platform (YouTube's list doubles as hidden tags; only the first few go in the text). */
export const TAG_LIMITS = { tiktok: 5, instagram: 5, youtube: 20 } as const;
/** Broad or data-source tags that don't help a small account get found. Dropped from TikTok and Instagram. */
export const BROAD_TAGS = new Set(["food", "healthyeating", "healthy", "nutrition", "nutriscore", "openfoodfacts", "fyp", "foryou", "foryoupage", "viral", "foodtok"]);

/** Drops the broad tags (keeps YouTube's list as is). */
export function focusedHashtags(tags: string[]): string[] {
  return tags.filter((t) => !BROAD_TAGS.has(t));
}

/** "Costco Kirkland Butter Ingredients: 38/100", the searchable YouTube Shorts title (max 100 characters). */
export function youtubeShortTitle(productName: string | null, overall: number): string {
  const name = (productName ?? "").replace(/\s+/g, " ").trim();
  const cased = name
    .split(" ")
    .map((w) => (w === w.toLowerCase() || w === w.toUpperCase() ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w))
    .join(" ");
  const tail = ` Ingredients: ${Math.round(overall)}/100`;
  return `${(cased || "This Product").slice(0, 100 - tail.length).trim()}${tail}`;
}

/** Disclaimer added to every caption (see disclaimer.ts). */
export const AI_NOTE = VIDEO_DISCLAIMER;
export const CTA = "Do you eat this? Tell me in the comments.";
export const OFF_CREDIT = "Grades and nutrition data: Open Food Facts (ODbL)";

export type CopyInput = {
  productName: string | null;
  overall: number;
  scriptTitle: string | null;
  offFacts?: string | null;
  ingredients: { name: string; score: number }[]; // label order
  /** What a viewer would type into TikTok search, from the script (e.g. "costco butter ingredients"). */
  searchPhrase?: string | null;
  /** The closing question the video asks, reused as the caption's comment prompt. */
  question?: string | null;
  /** Allergens on the label: written in the caption, since the short video no longer has time to say them. */
  allergens?: string[];
};

/** Lowercase, strip '#', spaces and punctuation, drop empties and duplicates. */
export function normalizeHashtags(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const tag = item.replace(/[^\p{L}\p{N}_]/gu, "").toLowerCase();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

/**
 * Up to `lead` of your standing tags first (default 3), then generated ones, then the rest.
 * Pass lead 0 to let the generated (product-specific) tags go first and your tags only fill the gaps.
 */
export function mergeHashtags(generated: string[], curated: string[], max = 10, lead = 3): string[] {
  return normalizeHashtags([...curated.slice(0, lead), ...generated, ...curated.slice(lead)]).slice(0, max);
}

function cleanCopy(v: unknown, titleMax: number, descMax: number, credit: boolean, tagMax = 10, cta = CTA, note = AI_NOTE): SocialCopy {
  const o = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  const title = (typeof o.title === "string" ? o.title.trim() : "").slice(0, titleMax);
  const desc = (typeof o.description === "string" ? o.description.trim() : "").slice(0, descMax);
  return {
    title,
    // body, call to action, disclaimer (the public link goes right after it), then the data credit
    description: [desc, cta, note, credit ? OFF_CREDIT : ""].filter(Boolean).join("\n\n"),
    hashtags: normalizeHashtags(o.hashtags).slice(0, tagMax),
  };
}

export type ParseCopyOptions = {
  /** "short": TikTok and Instagram captions get the short note (full disclaimer goes in a pinned comment). Default "full". */
  disclaimer?: "full" | "short";
};

/** `offCredit`: the scan used Open Food Facts data, so credit them (their licence asks for it). */
export function parseCopy(text: string, offCredit = false, cta = CTA, opts: ParseCopyOptions = {}): CopyResult {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Model returned no JSON");
  const data = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  const shortNote = opts.disclaimer === "short" ? CAPTION_DISCLAIMER_SHORT : AI_NOTE;
  return {
    tiktok: cleanCopy(data.tiktok, 100, 300, offCredit, 10, cta, shortNote),
    instagram: cleanCopy(data.instagram, 100, 600, offCredit, 10, cta, shortNote),
    // Older or sloppy answers may lack a YouTube block: fall back to the Instagram text. YouTube keeps the full disclaimer.
    youtube: cleanCopy(data.youtube ?? data.instagram, 100, 900, offCredit, 25, cta, AI_NOTE),
  };
}

/**
 * Scan copy after the model: the TikTok title carries the score, the YouTube Shorts title is the
 * fixed searchable form, and TikTok/Instagram hashtags drop the broad ones and stop at five.
 */
export function finishScanCopy(r: CopyResult, i: Pick<CopyInput, "productName" | "overall">): CopyResult {
  const score = `${Math.round(i.overall)}/100`;
  const tiktokTitle = r.tiktok.title.includes("/100") ? r.tiktok.title : `${r.tiktok.title.replace(/[.:!?\s]+$/, "")}: ${score}`.slice(0, 100);
  return {
    tiktok: { ...r.tiktok, title: tiktokTitle, hashtags: focusedHashtags(r.tiktok.hashtags).slice(0, TAG_LIMITS.tiktok) },
    instagram: { ...r.instagram, hashtags: focusedHashtags(r.instagram.hashtags).slice(0, TAG_LIMITS.instagram) },
    youtube: { ...r.youtube, title: youtubeShortTitle(i.productName, i.overall) },
  };
}

function buildPrompt(i: CopyInput): string {
  const list = (items: { name: string; score: number; position: number }[]) =>
    items.map((x) => `${x.name} (${x.score}, #${x.position} on the label)`).join(", ") || "none";
  const byScore = i.ingredients.map((x, n) => ({ ...x, position: n + 1 })).sort((a, b) => a.score - b.score);
  const score = `${Math.round(i.overall)}/100`;
  return `Write post copy for a TikTok, an Instagram Reel and a YouTube Short about a packaged food's ingredient scan.

Facts (use ONLY these; do not invent numbers, brands or health claims):
- Product: ${i.productName ?? "unnamed product"}
- Overall score: ${score} (100 = healthiest)
- Video title: ${i.scriptTitle ?? "n/a"}
${i.searchPhrase ? `- Search phrase people type: "${i.searchPhrase}"\n` : ""}${i.offFacts ? `- Open Food Facts: ${i.offFacts}\n` : ""}- Listed first on the label: ${i.ingredients[0]?.name ?? "unknown"}. Only this one may be called the first, top or main ingredient; a low score does NOT mean there is a lot of it.
- Lowest scoring (score, label position): ${list(byScore.slice(0, 3))}
- Highest scoring (score, label position): ${list(byScore.slice(-2).reverse())}

Code adds the closing question${i.question ? ` ("${i.question}")` : ""}, the disclaimer and the data credit after your description, so do NOT write a question, a disclaimer or "not medical advice" yourself.

TIKTOK IS A SEARCH ENGINE: people find these videos by typing what they want to know. So for TikTok:
- "title": the caption's first line: the search phrase as a plain sentence with the brand and product, then the score, e.g. "Costco Kirkland butter ingredients: ${score}". If the search phrase and the product name use different brand names, use the one in the search phrase. It must make sense on its own when TikTok cuts the caption off. No question, no jargon.
- "description": ONE line with the key finding in everyday words (a strength and a concern if both exist), in neutral words: no "shocking", "hidden", "toxic" or "clean". No Nutri-Score, NOVA, Green-Score or E-numbers; say "ultra-processed", "added sugar", "artificial colors" instead. Then "Full breakdown: fooddiescanner.com (link in bio)". Never mention tomorrow's video or the next product. 200 characters at most.
- "hashtags": exactly 4 or 5, one from each bucket that applies: STORE where the product is sold, only if the product name or brand clearly says so (costcofinds, aldifinds, traderjoes, walmartfinds, samsclub, targetfinds); BRAND or product (kirkland, oreo, kerrygold); NICHE topic (readthelabel, ingredientcheck, foodlabel, ultraprocessed); CATEGORY (butter, proteinpowder, snacks). NEVER broad tags such as food, healthyeating, nutrition, nutriscore, openfoodfacts, fyp or foryou.

Return ONLY a JSON object, no markdown fences:
{"tiktok": {"title": max 90 chars, "description": max 200 chars, "hashtags": 4 or 5 words without the # sign},
 "instagram": {"title": max 90 chars, "description": max 300 chars: the key finding with the score in one or two lines, then "Full breakdown at the link in bio", "hashtags": 3 to 5 words without the # sign from the same buckets, no broad tags},
 "youtube": {"title": max 90 chars (code replaces it with "<Product> Ingredients: ${score}"), "description": max 700 chars, first sentence is a keyword-rich summary of what the video shows, then 1-2 short lines of detail, then "Full breakdown: fooddiescanner.com", "hashtags": 18 to 20 words without the # sign, no duplicates, ordered most important first: product-specific search terms, then topic (ingredients, foodlabel), then broad (food, nutrition). They are used as YouTube tags and only the first 2 appear in the description}}
Keep every line balanced and unbiased: the same standard for every product, no hype and no alarm. No medical or disease claims, no emoji spam. Present the score as an ingredient review and opinion, not a verdict on the company: never call a product unsafe, harmful, toxic, dangerous or misleading, never suggest the brand is hiding or tricking anyone, and never tell people to stop buying it.`;
}

export { buildPrompt as buildCopyPrompt };

/** A wrong "X is the top ingredient" anywhere in the copy, or null. */
export function falseCopyClaim(r: CopyResult, first: string | undefined): string | null {
  for (const c of [r.tiktok, r.instagram, r.youtube]) {
    const bad = falseFirstClaim(`${c.title}\n${c.description}`, first);
    if (bad) return bad;
  }
  return null;
}

/** Removes any wrong claim that is still there after the retry. */
export function withoutFalseClaims(r: CopyResult, first: string | undefined): CopyResult {
  const clean = (c: SocialCopy): SocialCopy => ({
    ...c,
    title: dropFalseFirst(c.title, first) || "Ingredient label review",
    description: dropFalseFirst(c.description, first),
  });
  return { tiktok: clean(r.tiktok), instagram: clean(r.instagram), youtube: clean(r.youtube) };
}

export async function createCopy(input: CopyInput): Promise<CopyResult> {
  const question = input.question?.trim();
  const allergens = (input.allergens ?? []).filter(Boolean);
  const cta = [question ? `${question} Tell me in the comments.` : CTA, allergens.length ? `Allergens on the label: ${allergens.join(", ")}.` : ""].filter(Boolean).join("\n\n");
  const first = input.ingredients[0]?.name;
  const write = async (prompt: string) => parseCopy(await generateText(prompt), Boolean(input.offFacts), cta, { disclaimer: "short" });
  let parsed = await write(buildPrompt(input));
  const wrong = falseCopyClaim(parsed, first);
  if (wrong) parsed = await write(`${buildPrompt(input)}\n\nYour previous draft said "${wrong}", which is false: ${first} is listed first. Rewrite it.`).catch(() => parsed);
  return finishScanCopy(withoutFalseClaims(parsed, first), input);
}
