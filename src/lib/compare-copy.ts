import { generateText } from "./llm.ts";
import { parseCopy, type CopyResult } from "./copy.ts";
import type { CompareScript } from "./compare-script.ts";

// TikTok / Instagram / YouTube post copy for a comparison video, plus YouTube chapters
// taken from the voiceover timing.

export const COMPARE_CTA = "Which one would you pick? Tell me in the comments.";

export type CompareCopyInput = {
  products: { name: string; overall: number; offFacts?: string | null }[];
  script: CompareScript;
};

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * YouTube chapter lines ("0:00 Intro") from the script sections and word timings.
 * YouTube needs the first at 0:00, at least 3, each at least 10 s long; returns [] otherwise.
 */
export function youtubeChapters(script: CompareScript, names: string[], words: { start: number }[]): string[] {
  if (words.length === 0) return [];
  let wi = 0;
  const raw: { at: number; label: string }[] = [];
  for (const s of script.scenes) {
    const at = words[Math.min(wi, words.length - 1)]?.start ?? 0;
    wi += s.voiceover.trim() ? s.voiceover.trim().split(/\s+/).length : 0;
    const label =
      s.section === "hook" ? "Intro"
      : s.section === "intro" ? (s.product ? `Meet ${names[s.product - 1] ?? `product ${s.product}`}` : "The lineup")
      : s.section === "round" ? (s.round ? `Round: ${s.round}` : "Head to head")
      : s.section === "verdict" ? "The verdict"
      : "What to look for";
    // A chapter opens when the label changes (a round spans several scenes).
    if (raw[raw.length - 1]?.label !== label && !raw.some((r) => r.label === label)) raw.push({ at, label });
  }
  if (raw.length === 0) return [];
  raw[0].at = 0;
  const total = words[words.length - 1].start;
  const kept: { at: number; label: string }[] = [];
  for (const [i, c] of raw.entries()) {
    const next = raw[i + 1]?.at ?? total;
    if (kept.length && next - c.at < 10) continue; // too short: fold into the previous chapter
    kept.push(c);
  }
  return kept.length >= 3 ? kept.map((c) => `${mmss(c.at)} ${c.label}`) : [];
}

function buildPrompt(i: CompareCopyInput): string {
  const { verdict, title } = i.script;
  const names = i.products.map((p) => p.name);
  const lineup = names.map((n, k) => `${k + 1}. ${n}`).join("; ");
  const ranking = verdict.ranking.map((n) => names[n - 1]).join(" > ");
  return `Write post copy for a comparison video that puts ${names.length} packaged foods head to head by their ingredient labels. The video is posted as a TikTok, an Instagram Reel and a full YouTube video (3 to 5 minutes, landscape).

Facts (use ONLY these; do not invent numbers, brands or health claims):
- Products: ${lineup}
- Video title: ${title}
- Our pick (an opinion of the ingredient lists): ${names[verdict.winner - 1]}
- Full ranking: ${ranking}
- Why: ${verdict.summary || "n/a"}

DON'T SPOIL THE WINNER on TikTok and Instagram: tease it ("the winner surprised me"). YouTube may name it in the description, after the first two sentences.

TIKTOK IS A SEARCH ENGINE: for TikTok, "title" is a plain search phrase with the product names or category, the way people type it ("Which granola bar is healthiest?", "Oreo vs Chips Ahoy ingredients"). "description": first line rephrases the search, then one line with the most surprising contrast in everyday words, then "Full breakdown: fooddiescanner.com (link in bio)". "hashtags": exactly 3 to 5, one broad (food or healthyeating), one topic (foodlabel or ingredients), the rest product or category terms. No #fyp style tags.

Return ONLY a JSON object, no markdown fences:
{"tiktok": {"title": max 90 chars, "description": max 250 chars, "hashtags": 3 to 5 words without the # sign},
 "instagram": {"title": max 90 chars, "description": max 500 chars, "hashtags": 3 to 5 words without the # sign},
 "youtube": {"title": max 90 chars, searchable, names the matchup ("Oreo vs Chips Ahoy vs Hydrox: ingredients ranked"), "description": max 700 chars, first sentence is a keyword-rich summary naming every product, then 2-3 short lines on what the rounds cover and the verdict, "hashtags": 18 to 20 words without the # sign, most important first: broad (food, nutrition, healthyeating), topic (ingredients, foodlabel, foodcomparison), then each product and category search term. They are used as YouTube tags}}
No medical or disease claims, no emoji spam. The ranking is an opinion of ingredient lists, not a verdict on any company: never call a product unsafe, harmful, toxic, dangerous or misleading, never suggest a brand is hiding or tricking anyone, and never tell people to stop buying anything.`;
}

export async function createCompareCopy(i: CompareCopyInput, words: { start: number }[] = []): Promise<CopyResult> {
  const result = parseCopy(await generateText(buildPrompt(i)), i.products.some((p) => p.offFacts), COMPARE_CTA);
  const chapters = youtubeChapters(i.script, i.products.map((p) => p.name), words);
  if (chapters.length) {
    // Chapters go right after the summary so YouTube picks them up.
    const [first, ...rest] = result.youtube.description.split("\n\n");
    result.youtube.description = [first, `Chapters:\n${chapters.join("\n")}`, ...rest].join("\n\n");
  }
  return result;
}
