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

export function parseIdeas(text: string, productCount: number): ThumbIdea[] {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The AI returned no ideas. Try again.");
  const data = JSON.parse(text.slice(start, end + 1)) as { ideas?: unknown };
  const out: ThumbIdea[] = [];
  for (const raw of Array.isArray(data.ideas) ? data.ideas : []) {
    if (typeof raw !== "object" || raw === null) continue;
    const headline = (raw as { headline?: unknown }).headline;
    if (typeof headline !== "string" || !headline.trim() || headline.trim().length > HEADLINE_MAX || NOT_ALLOWED.test(headline)) continue;
    const d = parseDesign(raw, productCount);
    const text = d.headline.trim().toUpperCase();
    const marked = text.split(" ").some((w) => wordKey(w) === wordKey(d.highlight));
    out.push({ layout: d.layout, palette: d.palette, headline: text, highlight: marked ? d.highlight.toUpperCase() : "", spotlight: d.spotlight });
  }
  if (out.length === 0) throw new Error("The AI returned no usable ideas. Try again.");
  return out.slice(0, 3);
}

export async function createThumbnailIdeas(i: IdeasInput): Promise<ThumbIdea[]> {
  return parseIdeas(await generateText(buildIdeasPrompt(i)), i.products.length);
}
