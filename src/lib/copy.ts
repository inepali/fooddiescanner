import { generateText } from "./llm.ts";
import { VIDEO_DISCLAIMER } from "./disclaimer.ts";

// TikTok / Instagram / YouTube titles, descriptions and hashtags for a scanned product.

export type SocialCopy = { title: string; description: string; hashtags: string[] };
export type CopyResult = { tiktok: SocialCopy; instagram: SocialCopy; youtube: SocialCopy };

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
  /** Tomorrow's spoken teaser (it never names the product), so the caption can tease the next video. */
  nextTeaser?: string | null;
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

/** Up to 3 of your standing tags first, then generated ones, then the rest. */
export function mergeHashtags(generated: string[], curated: string[], max = 10): string[] {
  return normalizeHashtags([...curated.slice(0, 3), ...generated, ...curated.slice(3)]).slice(0, max);
}

function cleanCopy(v: unknown, titleMax: number, descMax: number, credit: boolean, tagMax = 10, cta = CTA): SocialCopy {
  const o = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  const title = (typeof o.title === "string" ? o.title.trim() : "").slice(0, titleMax);
  const desc = (typeof o.description === "string" ? o.description.trim() : "").slice(0, descMax);
  return {
    title,
    // body, call to action, disclaimer (the public link goes right after it), then the data credit
    description: [desc, cta, AI_NOTE, credit ? OFF_CREDIT : ""].filter(Boolean).join("\n\n"),
    hashtags: normalizeHashtags(o.hashtags).slice(0, tagMax),
  };
}

/** `offCredit`: the scan used Open Food Facts data, so credit them (their licence asks for it). */
export function parseCopy(text: string, offCredit = false, cta = CTA): CopyResult {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Model returned no JSON");
  const data = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  return {
    tiktok: cleanCopy(data.tiktok, 100, 300, offCredit, 10, cta),
    instagram: cleanCopy(data.instagram, 100, 600, offCredit, 10, cta),
    // Older or sloppy answers may lack a YouTube block: fall back to the Instagram text.
    youtube: cleanCopy(data.youtube ?? data.instagram, 100, 900, offCredit, 25, cta),
  };
}

function buildPrompt(i: CopyInput): string {
  const list = (items: { name: string; score: number }[]) =>
    items.map((x) => `${x.name} (${x.score})`).join(", ") || "none";
  const byScore = [...i.ingredients].sort((a, b) => a.score - b.score);
  return `Write post copy for a TikTok, an Instagram Reel and a YouTube Short about a packaged food's ingredient scan.

Facts (use ONLY these; do not invent numbers, brands or health claims):
- Product: ${i.productName ?? "unnamed product"}
- Overall score: ${i.overall}/100 (100 = healthiest)
- Video title: ${i.scriptTitle ?? "n/a"}
${i.offFacts ? `- Open Food Facts: ${i.offFacts}\n` : ""}- Lowest scoring (score): ${list(byScore.slice(0, 3))}
- Highest scoring (score): ${list(byScore.slice(-2).reverse())}

${i.nextTeaser ? `- Tomorrow's video, as teased in this one (never name the product, brand or store): ${i.nextTeaser}
` : ""}
TIKTOK IS A SEARCH ENGINE: people find these videos by typing questions. So for TikTok:
- "title": a plain search question or phrase with the product name, the way people type it, e.g. "Is Oreo healthy? Every ingredient ranked" or "What's in Rao's sauce? Every ingredient explained". No scores, no jargon.
- "description": first line repeats the search phrase in other words ("Oreo ingredients, honestly"). Then one balanced line with the key finding in everyday words (a strength and a concern if both exist), in neutral words: no "shocking", "hidden", "toxic" or "clean". No Nutri-Score, NOVA, Green-Score or E-numbers here; say "ultra-processed", "added sugar", "artificial colors" instead.${i.nextTeaser ? " End with a short line teasing tomorrow's video WITHOUT naming the product, brand or store (describe it by category, like the teaser above) and asking people to follow, e.g. \"Tomorrow: a store-brand version. Follow so you don't miss it.\"" : ""} Then "Full report: fooddiescanner.com (link in bio)".
- "hashtags": exactly 3 to 5: one broad (food or healthyeating), one topic (foodlabel or ingredients), and the rest product or category terms people search (oreo, cookies). No #fyp style tags.

Return ONLY a JSON object, no markdown fences:
{"tiktok": {"title": max 90 chars, "description": max 250 chars, "hashtags": 3 to 5 words without the # sign},
 "instagram": {"title": max 90 chars, "description": max 500 chars, "hashtags": 3 to 5 words without the # sign, mixing one or two broad tags with niche ones},
 "youtube": {"title": max 90 chars, searchable: the product name plus a plain hook such as "ingredients, honestly", "description": max 700 chars, first sentence is a keyword-rich summary of what the video shows, then 1-2 short lines of detail, "hashtags": 18 to 20 words without the # sign, no duplicates, ordered most important first: broad (food, nutrition, healthyeating), topic (ingredients, foodlabel, nutriscore), and product-specific search terms. They are used as YouTube tags}}
Keep every line balanced and unbiased: the same standard for every product, no hype and no alarm. No medical or disease claims, no emoji spam. Present the score as an ingredient review and opinion, not a verdict on the company: never call a product unsafe, harmful, toxic, dangerous or misleading, never suggest the brand is hiding or tricking anyone, and never tell people to stop buying it.`;
}

export async function createCopy(input: CopyInput): Promise<CopyResult> {
  return parseCopy(await generateText(buildPrompt(input)), Boolean(input.offFacts));
}
