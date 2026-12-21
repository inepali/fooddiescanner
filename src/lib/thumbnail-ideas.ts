import { generateText } from "./llm.ts";
import type { CompareScript } from "./compare-script.ts";
import { HEADLINE_MAX, parseDesign, wordKey, type ThumbIdea } from "./thumbnail.ts";

// Server-only: asks the AI for thumbnail headlines and looks.

export type IdeasInput = { products: { name: string; overall: number }[]; script: CompareScript };

export function buildIdeasPrompt(i: IdeasInput): string {
  const n = i.products.length;
  return `You design YouTube thumbnails. Give 3 clearly different ideas for a video that compares ${n} packaged foods by their ingredient labels. The picture is built from real photos of the products; you choose the big words and the layout.

Facts (use ONLY these):
- Products: ${i.products.map((p, k) => `${k + 1}. ${p.name}`).join("; ")}
- Video title: ${i.script.title}
- Hook spoken in the video: ${i.script.scenes[0]?.voiceover ?? ""}
- Our ranking, best first (an opinion): ${i.script.verdict.ranking.map((k) => i.products[k - 1]?.name).join(" > ")}
- Why: ${i.script.verdict.summary || "n/a"}

"headline": 2 to 4 short words, readable on a phone at stamp size. Open a question the video answers ("SAME AISLE. SAME JUNK?", "ONE CLEAR WINNER", "CHECK INGREDIENT #2"). It must be true to the facts and must not repeat the video title. Never give away the winner or a score.
"highlight": the one word of the headline to draw on a coloured block, copied exactly.
"layout": "versus" (products side by side, full height), "lineup" (all products in a row under the headline) or "spotlight" (one product big, the headline beside it). Use a different layout for each idea.
"spotlight": number of the product to show big (1 to ${n}).
"palette": "punch" (yellow), "alert" (red), "fresh" (green) or "night" (dark). Use a different one for each idea.

Return ONLY a JSON object, no markdown fences:
{"ideas": [{"headline": string, "highlight": string, "layout": string, "spotlight": integer, "palette": string}, ...]}
No medical or disease claims. Never call a product unsafe, harmful, toxic, poison, dangerous, banned, fake or a scam, and never suggest a brand is lying or hiding something.`;
}

const NOT_ALLOWED = /\b(toxic|toxins?|poison\w*|dangerous|deadly|harmful|unsafe|cancer\w*|kill\w*|banned|illegal|scam\w*|fraud\w*|fake|lie[sd]?|lying|liars?)\b/i;

export function parseIdeas(text: string, productCount: number, tall = false): ThumbIdea[] {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The AI returned no ideas. Try again.");
  const data = JSON.parse(text.slice(start, end + 1)) as { ideas?: unknown };
  const out: ThumbIdea[] = [];
  for (const raw of Array.isArray(data.ideas) ? data.ideas : []) {
    if (typeof raw !== "object" || raw === null) continue;
    const headline = (raw as { headline?: unknown }).headline;
    if (typeof headline !== "string" || !headline.trim() || headline.trim().length > HEADLINE_MAX || NOT_ALLOWED.test(headline)) continue;
    const d = parseDesign(raw, productCount, tall);
    const text = d.headline.trim().toUpperCase();
    const marked = text.split(" ").some((w) => wordKey(w) === wordKey(d.highlight));
    out.push({ layout: d.layout, palette: d.palette, headline: text, highlight: marked ? d.highlight.toUpperCase() : "", spotlight: d.spotlight });
  }
  if (out.length === 0) throw new Error("The AI returned no usable ideas. Try again.");
  return out.slice(0, 3);
}

export type ScanIdeasInput = {
  name: string;
  overall: number;
  /** Label order. */
  ingredients: { name: string; score: number; reason: string | null }[];
  hook: string | null;
  title: string | null;
};

export function buildScanIdeasPrompt(i: ScanIdeasInput): string {
  const worst = [...i.ingredients].sort((a, b) => a.score - b.score).slice(0, 4);
  const best = [...i.ingredients].sort((a, b) => b.score - a.score).slice(0, 2);
  const line = (x: ScanIdeasInput["ingredients"][number]) => `${x.name} (#${i.ingredients.indexOf(x) + 1} on the label, ${x.score}/100)`;
  return `You design vertical YouTube Shorts thumbnails. Give 3 clearly different ideas for a short video that reviews one packaged food by its ingredient label. The picture is a real photo of the product plus our score out of 100; you choose the big words and the look.

Facts (use ONLY these):
- Product: ${i.name}
- Our score: ${i.overall}/100 (drawn on the picture already, an opinion of the ingredient list)
- Ingredients on the label: ${i.ingredients.length}
- Weakest ingredients: ${worst.map(line).join("; ") || "n/a"}
- Best ingredients: ${best.map(line).join("; ") || "n/a"}
- Hook spoken in the video: ${i.hook ?? "n/a"}
- Video title: ${i.title ?? "n/a"}

"headline": 2 to 4 short words, readable at stamp size. Point at the most surprising true fact or ask the question the video answers ("SUGAR IS #1", "25 INGREDIENTS?", "READ THIS FIRST"). It must fit the score: no alarm for a good score, no praise for a poor one. Don't write the score or the full product name; both are in the picture.
"highlight": the one word of the headline to draw on a coloured block, copied exactly.
"layout": "photo" (photo fills the picture under the headline), "card" (tilted photo on a burst of colour) or "score" (our score very big beside the photo). Use a different one for each idea.
"palette": "punch" (yellow), "alert" (red, poor scores), "fresh" (green, good scores) or "night" (dark). Use a different one for each idea.

Return ONLY a JSON object, no markdown fences:
{"ideas": [{"headline": string, "highlight": string, "layout": string, "palette": string}, ...]}
No medical or disease claims. Never call a product unsafe, harmful, toxic, poison, dangerous, banned, fake or a scam, and never suggest a brand is lying or hiding something.`;
}

export async function createScanIdeas(i: ScanIdeasInput): Promise<ThumbIdea[]> {
  return parseIdeas(await generateText(buildScanIdeasPrompt(i)), 1, true);
}

export async function createThumbnailIdeas(i: IdeasInput): Promise<ThumbIdea[]> {
  return parseIdeas(await generateText(buildIdeasPrompt(i)), i.products.length);
}
