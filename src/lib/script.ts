import { generateText, TOO_LONG, type LlmImage } from "./llm.ts";
import { DEFAULT_TONE, TONES, parseTone, type Tone } from "./tones.ts";
import { HOOK_STYLES, hasBannedOpening, hookStyle, pickHookStyle, type HookStyle, type HookStyleId } from "./hooks.ts";

export { DEFAULT_TONE, TONES, parseTone, type Tone };

// A ~60s vertical social video, split into scenes. Each scene carries a visual
// prompt (for an image-to-video model such as fal.ai) and its voiceover line.
//
// Structure: a hook, then the GOOD (green) ingredients and their benefits, the
// FAIR/POOR ones with the context behind each concern, then a balanced summary
// and a closing question. The review is deliberately unbiased: one standard for
// every product, strengths and concerns given fair airtime, no reveal drama and
// no loaded words. No numeric score is spoken: the model is only told which
// group an ingredient is in.

export type Section = "hook" | "good" | "fair" | "poor" | "outro";
export const SECTIONS: Section[] = ["hook", "good", "fair", "poor", "outro"];

/** `custom`: one of your saved lines (re-added on every take). `edited`: you changed it by hand, so code never rewrites it. */
export type VideoScene = { seconds: number; visual: string; voiceover: string; photo?: number; section?: Section; custom?: boolean; edited?: boolean };
/** The product the model suggests scanning next, so each video sets up the next one. */
export type NextScan = { product: string; why: string; teaser: string; store?: string; /** Products-to-scan list item. */ targetId?: string };
export type VideoScript = { title: string; scenes: VideoScene[]; next?: NextScan; /** Opening style used (hooks.ts), so the next script picks a different one. */ hook?: HookStyleId };

export type ScriptInput = {
  productName: string | null;
  overall: number;
  allergens: string[];
  ingredients: { name: string; score: number; reason: string | null }[];
  /** Open Food Facts cross-check, when the product was matched. */
  offFacts?: string | null;
  /** Photos of the real product sent with the request, numbered from 1 in the prompt. */
  photos?: LlmImage[];
  tone?: Tone;
  /** Recent scans (newest first), so the "scan this next" pick builds a series instead of repeating. */
  recentScans?: { name: string; score: number }[];
  /** Products-to-scan list to pick tomorrow's scan from (ref T1, T2…; see targets.ts). */
  targets?: { ref: string; product: string; store: string; compare_group: string | null; status: string }[];
  /** Opening style for this script; picked by createScript when not set. */
  hookStyle?: HookStyle;
  /** Opening styles of the last few scripts (newest first), so the pick rotates. */
  recentHooks?: string[];
};

export type Group = "good" | "fair" | "poor";

/** Green 60+, yellow 40-59, red under 40 (the report's colors, with the two greens merged). */
export function groupFor(score: number): Group {
  return score >= 60 ? "good" : score >= 40 ? "fair" : "poor";
}

export type Candidate = { name: string; reason: string | null; position: number };

const TRIVIAL = /^(water|filtered water|purified water|spring water|carbonated water)$/i;

/** How many best and worst ingredients a video covers on a normal label. Shorter labels get fewer. */
export const LIST_SIZE = 5;

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** "the five best", "the best one", "no worst": spoken-style counts for the prompt. */
function countWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

/**
 * Ingredients worth talking about, per group: the best greens (most benefit),
 * the first yellows (biggest share of the product) and the worst reds (most
 * concern), ties broken by label position (earlier = more of it).
 */
export function pickCandidates(ings: ScriptInput["ingredients"]): Record<Group, Candidate[]> & {
  counts: Record<Group, number>;
  /** The five best ingredients overall (whatever their group) and the five worst, each with its group. */
  best: (Candidate & { group: Group })[];
  worst: (Candidate & { group: Group })[];
} {
  const rows = ings.map((x, i) => ({ ...x, position: i + 1, group: groupFor(x.score) }));
  const by = (g: Group) => rows.filter((r) => r.group === g);
  const toCand = (r: (typeof rows)[number]): Candidate => ({ name: r.name, reason: r.reason, position: r.position });

  const good = by("good")
    .filter((r) => !TRIVIAL.test(r.name.trim()))
    .sort((a, b) => b.score - a.score || a.position - b.position)
    .slice(0, 5);
  const fair = by("fair")
    .sort((a, b) => a.position - b.position)
    .slice(0, 3);
  const poor = by("poor")
    .sort((a, b) => a.score - b.score || a.position - b.position)
    .slice(0, 5);

  const ranked = rows.filter((r) => !TRIVIAL.test(r.name.trim()));
  const withGroup = (r: (typeof rows)[number]) => ({ ...toCand(r), group: r.group });
  const bestSorted = [...ranked].sort((a, b) => b.score - a.score || a.position - b.position);
  const worstSorted = [...ranked].sort((a, b) => a.score - b.score || a.position - b.position);
  // Up to five each, and only ingredients that really belong there: "best" is only good
  // (green) ingredients, "worst" is only fair or poor ones. So a clean label can have
  // zero worst, a junky one zero best, and no ingredient is ever in both lists.
  const best = bestSorted.filter((r) => r.group === "good").slice(0, LIST_SIZE).map(withGroup);
  const worst = worstSorted.filter((r) => r.group !== "good").slice(0, LIST_SIZE).map(withGroup);

  return {
    best,
    worst,
    good: good.map(toCand),
    fair: fair.map(toCand),
    poor: poor.map(toCand),
    counts: { good: by("good").length, fair: by("fair").length, poor: by("poor").length },
  };
}

function overallFeel(overall: number): string {
  return overall >= 70 ? "mostly on the good side" : overall >= 45 ? "a mixed bag" : "mostly on the concerning side";
}

/** About 2.5 spoken words per second: 60 seconds is roughly 145 words. */
export const MIN_WORDS = 125;
export const MAX_WORDS = 175;

export function wordCount(script: VideoScript): number {
  return script.scenes.reduce((n, sc) => n + (sc.voiceover.trim() ? sc.voiceover.trim().split(/\s+/).length : 0), 0);
}

/** A label this long is summarised: the model only ever sees the ten ingredients that matter, plus a note not to try to cover the rest. */
export const LONG_LABEL = 25;

export function buildPrompt(i: ScriptInput, compact = false) {
  const photoCount = Math.min(i.photos?.length ?? 0, 4);
  const tone = TONES[i.tone ?? DEFAULT_TONE];
  const c = pickCandidates(i.ingredients);
  const long = compact || i.ingredients.length > LONG_LABEL;
  const lines = (list: Candidate[]) =>
    list.length === 0
      ? "(none)"
      : list.map((x) => `- ${x.name} (#${x.position} on the label)${x.reason ? `: ${x.reason}` : ""}`).join("\n");

  const tagged = (list: (Candidate & { group: Group })[]) =>
    list.length === 0
      ? "(none)"
      : list.map((x) => `- ${x.name} [${x.group}] (#${x.position} on the label)${x.reason ? `: ${x.reason.slice(0, 160)}` : ""}`).join("\n");
  const concerning = i.overall < 60;

  // The video covers as many best/worst ingredients as the label really has (five each at most).
  const nb = c.best.length;
  const nw = c.worst.length;
  const B = countWord(nb);
  const W = countWord(nw);
  const best = nb === 1 ? "the best ingredient" : `the ${B} best ingredients`;
  const worst = nw === 1 ? "the worst ingredient" : `the ${W} worst ingredients`;
  const short = nb < LIST_SIZE || nw < LIST_SIZE;
  const fewIngredients = nb + nw <= 4;
  const shortNote = short
    ? `\nCOUNTS FOR THIS LABEL: this video covers ${nb === 0 ? "NO best ingredients" : best} and ${nw === 0 ? "NO worst ingredients" : worst}, NOT five and five. ${nw === 0 ? "Nothing on this label is fair or poor, so there is nothing to warn about: never say \"worst\", \"worse\" or \"I'd worry about\", and never invent a concern. " : ""}${nb === 0 ? "Nothing on this label is on the good side: never invent a benefit. " : ""}Use exactly these numbers everywhere (hook, teasers, transitions, countdown). Never say "five" or any other count that does not match the two lists below, and never call the same ingredient both good and bad.${fewIngredients ? ` With so few ingredients to cover, spend more time on each one (what it is, why it is in there, where it sits on the label) to fill the minute${i.ingredients.length <= 3 ? ", and say that a short ingredient list is itself worth noticing" : ""}.` : ""}\n`
    : "";
  const bestHeader = nb === 0 ? "THE BEST ingredients" : nb === 1 ? "THE BEST ingredient" : `THE ${B.toUpperCase()} BEST ingredients`;
  const worstHeader = nw === 0 ? "THE WORST ingredients" : nw === 1 ? "THE WORST ingredient" : `THE ${W.toUpperCase()} WORST ingredients`;
  const hook = i.hookStyle ?? HOOK_STYLES[0];
  const hookExamples = hook.examples.map((e) => `"${e}"`).join(" or ");
  const goodStep =
    nb === 0
      ? `2. "good": skip this section (no ingredient here is on the good side); say so in one honest line inside the hook or the first "poor" scene.`
      : `2. "good" (${nb <= 2 ? "1 scene" : "2 scenes"}): ${best.toUpperCase()}, best first, ${nb <= 2 ? "two or three short lines each" : "one short line each (about 10 to 12 words)"}: its name and one well-established benefit in plain words ("a source of fiber", "a source of protein"). Do not oversell: no "superfood", no "super healthy", and if an ingredient is simply neutral, say it is a basic, unremarkable ingredient. ${nw === 0 ? "" : `End this part with a neutral signpost to the other side of the label, using the real count, for example "Now ${nw === 1 ? "the one ingredient" : `the ${W} ingredients`} worth a closer look."`}`;
  const poorStep =
    nw === 0
      ? `3. "poor": skip this section. Nothing on this label needs a warning: say so with relief in the outro instead of inventing a concern.`
      : `3. "poor" (${nw <= 2 ? "1 or 2 scenes" : "2 or 3 scenes"}): ${worst.toUpperCase()}, in label order (no countdown, no saving one for a dramatic reveal). For each, give the full picture in plain words: where it sits on the label (how much of it there is), why it is used in this kind of product (sweetness, texture, shelf life, color), the widely discussed nutrition concern, and the context (amount, how often it is eaten, who may want to watch it, such as people limiting added sugar or sodium). Say "may" where the science is not settled, and say so plainly when experts disagree or the evidence is limited. Talk about the ingredient, never the company.`;

  const recent = (i.recentScans ?? []).slice(0, 15);
  const recentLine = recent.length
    ? recent.map((r) => `${r.name} (${groupFor(r.score)})`).join("; ")
    : "(none yet)";

  const targetList = (i.targets ?? [])
    .map((t) => `- ${t.ref}: ${t.product} (${t.store}${t.compare_group ? `, group ${t.compare_group}` : ""}${t.status === "next" ? ", WANTED" : ""})`)
    .join("\n");

  const longNote = long
    ? `\nLONG LABEL: this product lists ${i.ingredients.length} ingredients. Do NOT try to cover them all and do not deliberate over the rest: use only the ingredients listed in the two lists below, say once that the list is long (\"a very long ingredient list\"), and answer straight away with the JSON.\n`
    : "";

  return `You write 60-second vertical (9:16) videos for TikTok and Instagram Reels that read a packaged food's ingredient label out loud and give a balanced, unbiased review of what it means for your health. You are a fair reviewer: you neither sell nor attack the product. You never say or show any numeric score.

TONE: ${tone.prompt}

${longNote}${shortNote}
FACTS
- Product: ${i.productName ?? "unnamed product"}
- Overall feel (say it in words if you want, never as a number): ${overallFeel(i.overall)}
- Allergens on the label: ${i.allergens.join(", ") || "none stated"}
- Ingredients on the label: ${i.ingredients.length} (${c.counts.good} good, ${c.counts.fair} fair, ${c.counts.poor} poor)
${i.offFacts ? `- Open Food Facts says: ${i.offFacts}. Use only as supporting evidence inside the good or poor section (for example, NOVA group 4 means ultra-processed), never as the headline. Say each of these by name exactly once, in the section where it fits (for example \"Nutri-Score D\", \"NOVA group 4\", \"Green-Score B\"), because the video shows a badge for it the moment you say it.\n` : ""}
${bestHeader} on this label, best first (group in brackets; never say the group or any number out loud):
${tagged(c.best)}

${worstHeader} on this label, worst first:
${tagged(c.worst)}

Return ONLY a JSON object (no markdown fences) shaped like:
{ "title": string, "scenes": [ { "section": "hook" | "good" | "fair" | "poor" | "outro", "seconds": integer, "visual": string, "voiceover": string${photoCount ? ', "photo": integer' : ""} } ], "next_scan": { ${targetList ? '"target": string, ' : ""}"product": string, "store": string, "why": string, "teaser": string } }

TOMORROW'S SCAN ("next_scan"): pick ONE real, widely sold packaged product to scan next, so the videos connect like a series and people follow for the next episode. Already scanned (newest first; never pick one of these): ${recentLine}.
${
    targetList
      ? `- PICK FROM THIS PRODUCTS-TO-SCAN LIST whenever one connects (set "target" to its ref, e.g. "T3", and copy its product and store). Same group = a direct rival of this product; WANTED = the admin wants it soon. Only if nothing fits, suggest another product and set "target" to "".\n${targetList}\n`
      : ""
  }- Connect the dots: a head-to-head with this product (the store brand vs the name brand, the "healthy" version vs the regular one, the kids' version, the same category from another aisle), or the next step in a running theme. Prefer products people argue about or buy every week.
- "product": the product name as it appears in the shop (brand + product); this is for the admin only and is never spoken. "why": one sentence for the admin on why it connects. "teaser": one short spoken line, 12 words or fewer, that NEVER names the product, the brand or the store. Describe it only by its category or the angle, e.g. "Tomorrow: a store-brand version. How does its label compare?" or "Tomorrow: another cereal from the same aisle."
- Never claim or hint what tomorrow's result will be ("is it any better?", "even worse?"): stay neutral.
- Never say tomorrow's product, brand or store anywhere in the voiceover.

BE UNBIASED (this matters more than anything else in the video):
- One standard for every product: judge only the ingredient list against the published Fooddie Scanner scoring rubric. Brand, price, popularity, packaging and front-of-pack claims never change the review, in either direction.
- Fair airtime: strengths and concerns each get time in proportion to what is really on the label. A mostly good label must sound mostly good; a mostly concerning one must sound that way. Never inflate a small concern to make the video exciting, and never play one down to sound nice.
- Context, not alarm: every concern comes with its amount (label position), its purpose in the product and who it matters most for. Every benefit is a modest, well-established one.
- Neutral words only: never use loaded words such as "shocking", "scary", "hiding", "sneaky", "toxic", "poison", "chemicals", "junk", "clean", "dirty", "guilt-free", "superfood", "miracle" or "fake food".
- Inform, don't decide: give people what they need to decide for their own diet. No commands ("avoid this", "never buy", "ditch it").

STORY PLAN: "${nb === 0 ? "no best" : best} first, ${nw === 0 ? "nothing to flag" : `then ${worst}`}, then a balanced summary". ${
    concerning
      ? "SUMMARY FOR THIS PRODUCT: by the scoring rubric, this ingredient list sits on the lower side. Say that near the end in words, attributed to the rubric (\"by our scoring rubric\", \"on our scale\"), not as a personal judgment. In the same breath name its main strength, if it has one, so the summary is fair. Use \"may\" and \"can\", never state a medical fact the facts above do not support, and never call the product or any ingredient unsafe, harmful, toxic or poison. Leave how often to eat it to the viewer."
      : `SUMMARY FOR THIS PRODUCT: by the scoring rubric, this ingredient list is mostly on the good side. Say so plainly, attributed to the rubric, and let ${nb === 0 ? "the good news" : best} get a little more time.${nw === 0 ? " There is nothing to warn about on this label: say that simply and give the good ingredients the full minute." : " Still give each ingredient listed for a closer look (all of them are fair or poor) its full context: what it is, why it is there, and the specific concern, in two short sentences instead of one, so the review stays even-handed."}`
  }

STRUCTURE (in this order, 7 to 9 scenes, "seconds" adding up to about 60; the retention hooks below are woven into these scenes, they are not extra scenes):
1. "hook" (about 4 s): OPENING STYLE FOR THIS VIDEO, ${hook.rule} In the style of ${hookExamples}, but written fresh for THIS product: never copy an example word for word, and never invent a fact to fit the style. The first sentence is 10 words or fewer and is said in the first two seconds. NEVER start with "Healthy", "Is this healthy?", "Is this actually healthy?", "Looks healthy" or any one-word question: every video used to open that way and viewers scroll past it. Within the first five seconds, say the product type in the plain words people type into search ("this cereal", "what's in these crackers"), because TikTok search reads the speech. Never open by announcing the format or the counts ("I'll show you the five best and five worst"): that is the line viewers scroll past. Do not mention a score.
${goodStep}
${poorStep}
4. "outro" (about 8 s): the balanced summary in words (no number), then a "What to look for" tip: if someone wants a version of this kind of product with fewer of the flagged ingredients, which concrete label rules they can check in the shop ("look for added sugar further down the list, or none at all"). Name no brands and invent no numbers beyond simple label rules. Then the "next_scan" teaser, word for word (it never names the product). Then a short, open question that invites comments without leading the answer, such as "Do you eat this?" or "What do you look for on a label?". Then ONE closing line, 20 words or fewer, in your own words and the tone above, that asks viewers to comment their answer, like the video, and follow (or subscribe) for tomorrow's scan. Say it the way a friendly creator talks to camera, for example "Tell me in the comments, and if this helped, give it a like and follow for tomorrow's." or "Drop your answer below. Like and subscribe so you catch the next one." Never copy those word for word, and never rattle off a robotic list like "Like, comment and subscribe!". The video MUST end with that question followed by that closing line.
Do not use a "fair" scene. Cover exactly the ingredients in the two lists above, no more and no fewer, and use their real counts.

KEEP PEOPLE WATCHING (signposts, not cliffhangers). Viewers tend to drop off around 10-15 seconds, so plant three neutral signposts. Count time at about 2.5 spoken words per second:
- Near 0:15: the last sentence of the scene that ends near the 15-second mark tells people what comes next in neutral words, for example "Next, the part of the label worth a closer look." Name no ingredient and no number in it.
- Near 0:35: a second signpost, for example "One more thing on this label is worth knowing." It points at real, useful information, never at a "scary" reveal.
- Closing: end the "outro" with the summary, the "What to look for" tip, tomorrow's teaser, the final question and the friendly comment, like and follow line from rule 4.
Pay each signpost off within the next 10-20 seconds. A signpost must never promise something the video does not deliver, and must not be clickbait, a scare tactic or a numeric score. Plan the scene lengths so a scene boundary lands near 0:15 and near 0:35.
MAKE IT WORTH WATCHING (story craft). Interesting and fair at the same time:
- Use the opening style given in rule 1, built on a TRUE, notable fact about this label (good or bad). Never open with "Hey guys" or "Today I'm looking at".
- Plain words beat jargon: if you name a rating such as Nutri-Score or NOVA group, say what it means right after in everyday words ("NOVA group 4. That means ultra-processed."). E-numbers and chemical names get a plain-words nickname ("a flavor booster called E621").
- Use label order as drama: ingredients are listed from most to least, so where an ingredient sits is a real, checkable fact ("Sugar is number two. Ingredients are listed by amount, so that's a lot.").
- At most one comparison per video, qualitative and fair ("sweeter than a plain oat cereal, simpler than most granola bars"). No made-up numbers, statistics or studies.
- Rhythm: short punchy sentences, mostly 10 words or fewer, with a beat of contrast ("Looks simple. Reads differently."). Speak to "you". Strong verbs. No filler, no throat-clearing, no repeating the product name more than twice.
- Earn trust: give the good news and the concerns in the same honest voice. Aim for "that's useful to know", never fear, shame or hype. Stay truthful: a shareable video is one people can fact-check.
- "title": a short, neutral, curiosity-driven title (under 60 characters) that promises something this video delivers, such as "Every ingredient in this cereal, explained". No alarm words.

${
    photoCount
      ? `
${photoCount} photo${photoCount === 1 ? "" : "s"} of the actual product ${photoCount === 1 ? "is" : "are"} attached, numbered 1 to ${photoCount} in the order shown. Look at ${photoCount === 1 ? "it" : "them"} and:
- Write each "visual" about what is really visible (the packaging, colors, shape, setting), and set "photo" to the number of the photo that scene should animate. Use every photo at least once; scenes without a matching photo may omit "photo".
- Treat text printed on the packaging (for example "natural", "low sugar") as marketing, not fact. The facts above are the facts.
- Do not name a brand unless it is clearly printed on the product.
`
      : ""
  }
RULES
- "visual": one concrete sentence describing what is on screen, written as a prompt for an image-to-video model (subject, setting, camera movement). No on-screen text, no logos, no real people's names.
- "voiceover": the spoken line, about 2.5 words per second of the scene, in the tone above.
- LENGTH IS A HARD LIMIT: the whole video is about 1 minute. Total narration across all scenes must be between ${MIN_WORDS} and ${MAX_WORDS} words (aim for about 145), and "seconds" must add up to 55-62. Be concise: short sentences, no filler, no repeating yourself. The retention hooks and the closing question count toward this total.
- Only talk about ingredients listed above. Do not invent ingredients, numbers or studies.
- Health statements must be widely accepted nutrition basics, phrased with "may", "can" or "tends to", and consistent with the note shown for that ingredient. If you are not sure a benefit or concern is well established, leave that ingredient out.
- No disease claims, no "cures", "treats", "prevents", "detox" or weight-loss promises, and no scare tactics. Do not shame people for eating it.
- RUBRIC, NOT OPINION: the summary and which ingredients are flagged come from the published scoring rubric ("by our rubric", "on our scale"), not a personal taste and not a fact about the product. Never say or suggest a product is unsafe, dangerous, harmful, toxic, illegal, banned, contaminated or mislabeled.
- TALK ABOUT INGREDIENTS, NOT THE COMPANY: never say or suggest a brand is lying, misleading, hiding, tricking, cheating or doesn't care about people. Describe front-of-pack claims neutrally ("the front says 'natural'; here's the ingredient list") and let viewers decide.
- Never tell viewers to stop buying, boycott or throw out a specific product. The "What to look for" tip stays about label rules, never a brand.`;
}

/** Words a balanced review never uses: a draft with any of them is asked for once more. */
const LOADED = /\b(shocking|shocked|scary|terrifying|hiding|hidden|sneaky|toxic|poison(?:ous)?|junk|guilt[- ]free|superfood|miracle|fake food|disgusting|gross|nasty|dirty)\b/i;

/** The first loaded word in the narration (lines you wrote yourself are left alone), or null. */
export function loadedWord(script: VideoScript): string | null {
  for (const sc of script.scenes) {
    if (sc.custom || sc.edited) continue;
    const m = sc.voiceover.match(LOADED);
    if (m) return m[0];
  }
  return null;
}

/** Spoken when the model's teaser named tomorrow's product: category-free and neutral. */
export const GENERIC_TEASER = "Tomorrow: another everyday label from the same aisle.";

/** Words too common to count as a brand on their own ("Great Value" starts with "great"). */
const NOT_A_BRAND = new Set([
  "the", "great", "simple", "simply", "original", "organic", "natural", "classic", "pure", "real", "good", "fresh", "best", "our", "family", "home", "kids", "whole", "plain", "light", "lite", "free",
  // category words that can start a product name ("Chips Ahoy") but are fine to say on their own
  "chips", "cookies", "cookie", "cereal", "bread", "milk", "yogurt", "crackers", "bars", "bar", "sauce", "juice", "pasta", "cheese", "peanut", "butter", "frozen", "chicken", "oat", "oats", "granola", "snack", "snacks", "protein", "energy", "ice", "cream", "chocolate", "rice", "coffee", "tea", "water", "soda", "honey", "sweet", "salted", "baked",
]);

const norm = (x: string) => x.toLowerCase().replace(/[’']/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();

/**
 * True when `text` names tomorrow's product: its full name, or its brand (first word), unless
 * that brand is a common word or is shared with the product in this video.
 */
export function namesProduct(text: string, product: string, current?: string | null): boolean {
  const t = ` ${norm(text)} `;
  const p = norm(product);
  if (!p) return false;
  if (t.includes(` ${p} `)) return true;
  const brand = p.split(" ")[0].replace(/'s$/, "");
  if (brand.length < 3 || NOT_A_BRAND.has(brand)) return false;
  if (current && ` ${norm(current)} `.includes(` ${brand}`)) return false;
  return t.includes(` ${brand} `) || t.includes(` ${brand}'s `);
}

/**
 * Tomorrow's scan is teased without its name: a teaser that names the product (or its brand)
 * is swapped for a generic one, and any spoken sentence that names it is replaced by the
 * teaser (or dropped when the teaser is already said). Your own lines are left alone.
 */
export function hideNextName(script: VideoScript, currentProduct?: string | null): VideoScript {
  const next = script.next;
  if (!next?.product) return script;
  const named = (x: string) => namesProduct(x, next.product, currentProduct);
  const store = next.store ? norm(next.store) : "";
  const teaser = !next.teaser || named(next.teaser) || (store && ` ${norm(next.teaser)} `.includes(` ${store} `)) ? GENERIC_TEASER : next.teaser;
  let changed = teaser !== next.teaser;
  const scenes = script.scenes.map((sc) => {
    if (sc.custom || sc.edited || !named(sc.voiceover)) return sc;
    changed = true;
    const sentences = sc.voiceover.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [sc.voiceover];
    let used = sc.voiceover.includes(teaser);
    const out = sentences
      .map((x) => {
        if (!named(x)) return x;
        if (used) return "";
        used = true;
        return `${teaser} `;
      })
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    return { ...sc, voiceover: out };
  });
  if (!changed) return script;
  return { ...script, scenes: scenes.filter((sc) => sc.voiceover.trim()), next: { ...next, teaser } };
}

export function parseScript(text: string): VideoScript {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Model returned no JSON");
  const data = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;

  const scenes: VideoScene[] = [];
  for (const s of Array.isArray(data.scenes) ? data.scenes.slice(0, 30) : []) {
    if (typeof s !== "object" || s === null) continue;
    const o = s as Record<string, unknown>;
    const visual = typeof o.visual === "string" ? o.visual.trim() : "";
    const voiceover = typeof o.voiceover === "string" ? o.voiceover.trim() : "";
    const seconds = Math.round(Number(o.seconds));
    if (!visual || !voiceover) continue;
    const photo = Math.round(Number(o.photo));
    const section = SECTIONS.find((x) => x === o.section);
    scenes.push({
      seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : 8,
      visual,
      voiceover,
      ...(Number.isInteger(photo) && photo >= 1 && photo <= 12 ? { photo } : {}),
      ...(section ? { section } : {}),
      ...(o.custom === true ? { custom: true } : {}),
      ...(o.edited === true ? { edited: true } : {}),
    });
  }
  if (scenes.length === 0) throw new Error("Model returned no scenes");

  const title = typeof data.title === "string" && data.title.trim() ? data.title.trim() : "Ingredient check";
  const next = parseNext(data.next_scan ?? data.next);
  const hook = hookStyle(typeof data.hook === "string" ? data.hook : undefined)?.id;
  return { title, scenes, ...(next ? { next } : {}), ...(hook ? { hook } : {}) };
}

function parseNext(v: unknown): NextScan | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const str = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const product = str(o.product, 120);
  if (!product) return null;
  const store = str(o.store, 40);
  // From the model: "target": "T3" (the route maps it to the list item's id). From a saved script: "targetId": uuid.
  const saved = typeof o.targetId === "string" && /^[0-9a-f-]{36}$/i.test(o.targetId) ? o.targetId : "";
  const ref = /^T\d{1,3}$/.test(str(o.target, 5)) ? str(o.target, 5) : "";
  const targetId = saved || ref;
  return { product, why: str(o.why, 300), teaser: str(o.teaser, 160), ...(store ? { store } : {}), ...(targetId ? { targetId } : {}) };
}

/** Friendly closing lines (comment + like + follow/subscribe), used when the model's ending misses one of them. */
export const CLOSERS = [
  "Tell me in the comments, and if this helped, give it a like and follow for tomorrow's.",
  "Drop your answer below. And hit like and follow so you catch the next one.",
  "Let me know in the comments. Like and subscribe if you want more of these.",
  "Comment your answer, give this a like, and follow along for tomorrow's scan.",
];
const ASKS_COMMENT = /\b(comments?|commenting|below|let me know|tell me)\b/i;
const ASKS_LIKE = /\blike\b/i;
const ASKS_FOLLOW = /\b(follow|subscribe)\b/i;
/** A short "comment" call to action on its own, such as the old "Comment your answer.": replaced, not repeated. */
const BARE_CTA = /\s*(?:(?:comment|drop|tell me|let me know)[^.!?]{0,40}|(?:like and comment|comment and like)[^.!?]{0,30})[.!]?\s*$/i;

function closerFor(script: VideoScript): string {
  let h = 0;
  for (const ch of script.title) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CLOSERS[h % CLOSERS.length];
}

/** True when the words after the last question ask for a comment, a like and a follow (or subscribe). */
export function hasClosingCta(text: string): boolean {
  if (!text.includes("?")) return false;
  const tail = text.slice(text.lastIndexOf("?") + 1);
  return ASKS_COMMENT.test(tail) && ASKS_LIKE.test(tail) && ASKS_FOLLOW.test(tail);
}

/**
 * Every script must end on a question, then a friendly line asking to comment, like and follow.
 * If the model forgot either, add it (a bare "Comment your answer." is swapped for the full line).
 */
export function ensureHook(script: VideoScript): VideoScript {
  const last = script.scenes[script.scenes.length - 1];
  if (!last || last.edited) return script; // you wrote the ending yourself: leave it as is
  const text = last.voiceover.trim();
  let out = text;
  if (!hasClosingCta(out)) {
    if (!out.includes("?")) out = `${out} Do you eat this?`;
    const q = out.lastIndexOf("?");
    let tail = out.slice(q + 1);
    if (BARE_CTA.test(tail) && !ASKS_FOLLOW.test(tail)) tail = tail.replace(BARE_CTA, "");
    out = `${out.slice(0, q + 1)}${tail.trimEnd()} ${closerFor(script)}`.replace(/\s+/g, " ").trim();
  }
  if (out === text) return script;
  const scenes = script.scenes.slice(0, -1);
  scenes.push({ ...last, voiceover: out });
  return { ...script, scenes };
}

const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/**
 * Catches a script that says a count the label doesn't have, such as "the five worst"
 * when there are two, or any "worst" talk when nothing is fair or poor. Returns what is
 * wrong, or null when the counts match.
 */
export function wrongCount(script: VideoScript, best: number, worst: number): string | null {
  const text = narration(script).toLowerCase();
  const said = (kind: "best" | "worst") => {
    const words = kind === "best" ? "best|healthiest" : "worst|worse";
    const re = new RegExp(`\\b(one|two|three|four|five|six|seven|eight|nine|ten|\\d+)\\s+(?:(?:${words})\\b${kind === "worst" ? "|(?:(?:ingredients?|things?|ones?)\\s+)?(?:i'?d|to)\\s+worry" : ""})`, "g");
    return [...text.matchAll(re)].map((m) => COUNT_WORDS[m[1]] ?? Number(m[1]));
  };
  const badBest = said("best").find((n) => n !== best);
  if (badBest !== undefined) return `it says ${badBest} best, but there ${best === 1 ? "is" : "are"} ${best === 0 ? "none" : best}.`;
  const badWorst = said("worst").find((n) => n !== worst);
  if (badWorst !== undefined) return `it says ${badWorst} worst, but there ${worst === 1 ? "is" : "are"} ${worst === 0 ? "none" : worst}.`;
  if (worst === 0 && /\b(the worst|worst ones?|i'?d worry about)\b/.test(text)) return "it talks about worst ingredients, but nothing on this label is fair or poor.";
  return null;
}

/** How many best and worst ingredients a label has (the counts every script must use). */
export function labelCounts(ings: ScriptInput["ingredients"]): { best: number; worst: number } {
  const c = pickCandidates(ings);
  return { best: c.best.length, worst: c.worst.length };
}

const NUM = "one|two|three|four|five|six|seven|eight|nine|ten|\\d+";
const WORRY_TALK = /\b(i'?d worry|to worry about|worst|worse|stay to the end|stay till the end|stick around for the bad|what's hiding|wait (?:until|till) you hear)\b/i;
const NOTHING_TO_WORRY = /\b(nothing|no)\b[^.!?]*\b(worry|worst|worse|concern)/i;

/**
 * Code-level safety net for the counts, run on every new script and again before each voice take
 * (so scripts saved before a fix are corrected too): "the five I'd worry about" becomes the real
 * count, and when nothing on the label is fair or poor, every sentence that talks about worst
 * ingredients, plus the "stay to the end" that leads into them, is removed. Lines the user added
 * themselves (custom scenes) are left alone.
 */
export function fixCounts(script: VideoScript, best: number, worst: number): VideoScript {
  const swap = (text: string, nouns: string, n: number, worry: boolean) =>
    text.replace(
      new RegExp(`\\b(${NUM})(\\s+(?:(?:${nouns})\\b${worry ? "|(?:(?:ingredients?|things?|ones?)\\s+)?(?:i'?d|to)\\s+worry" : ""}))`, "gi"),
      (m, num: string, rest: string) => {
        const word = countWord(n);
        const out = num[0] === num[0].toUpperCase() && /[a-z]/i.test(num) ? word[0].toUpperCase() + word.slice(1) : word;
        return n > 0 ? `${out}${rest}` : m;
      },
    );
  const scenes: VideoScene[] = [];
  for (const sc of script.scenes) {
    if (sc.custom || sc.edited) {
      scenes.push(sc);
      continue;
    }
    let text = sc.voiceover;
    if (worst === 0) {
      const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [text];
      text = sentences.filter((x) => !WORRY_TALK.test(x) || NOTHING_TO_WORRY.test(x)).join("").trim();
    } else {
      text = swap(text, "worst|worse", worst, true);
    }
    if (best > 0) text = swap(text, "best|healthiest", best, false);
    if (!text.trim()) continue; // a scene that was only "worst" talk is dropped
    scenes.push({ ...sc, voiceover: text.trim() });
  }
  return scenes.length ? { ...script, scenes } : script;
}

export async function createScript(rawInput: ScriptInput): Promise<VideoScript> {
  const style = rawInput.hookStyle ?? pickHookStyle(rawInput.recentHooks);
  const input = { ...rawInput, hookStyle: style };
  const result = await writeScript(input);
  return { ...result, hook: style.id };
}

async function writeScript(input: ScriptInput): Promise<VideoScript> {
  const base = buildPrompt(input);
  const counts = labelCounts(input.ingredients);
  let prompt = base;
  let compactPrompt = false;
  let photos = input.photos ?? [];
  let best: VideoScript | null = null;
  let lastText = "";
  // Up to 3 tries: bad/empty output is retried as is; a draft that runs too long or short is retried with its word count.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      lastText = await generateText(prompt, photos);
    } catch (err) {
      // Out of room on a long label: try again with the short prompt (and fewer photos), instead of failing.
      if (err instanceof Error && err.message.startsWith(TOO_LONG) && attempt < 2) {
        compactPrompt = true;
        photos = photos.slice(0, 1);
        prompt = buildPrompt({ ...input, photos }, true);
        continue;
      }
      throw err instanceof Error ? new Error(err.message.replace(TOO_LONG, "")) : err;
    }
    let script: VideoScript;
    try {
      script = ensureHook(hideNextName(fixCounts(parseScript(lastText), counts.best, counts.worst), input.productName));
    } catch (err) {
      if (attempt === 2 && !best) {
        const snippet = lastText.trim().replace(/\s+/g, " ").slice(0, 160);
        throw new Error(`${err instanceof Error ? err.message : "Bad script"}. The model said: "${snippet || "(nothing)"}"`);
      }
      continue;
    }
    const words = wordCount(script);
    const countError = wrongCount(script, counts.best, counts.worst);
    if (attempt < 2 && hasBannedOpening(script.scenes[0]?.voiceover ?? "")) {
      // Opened with "Is this healthy?" again: ask once more for the chosen style.
      if (!best) best = script;
      prompt = `${compactPrompt ? buildPrompt(input, true) : base}\n\nYour previous draft opened with "${script.scenes[0].voiceover.split(/[.?!]/)[0]}", which is banned. Rewrite it with an opening in this style: ${input.hookStyle?.rule ?? ""}`;
      continue;
    }
    const loaded = loadedWord(script);
    if (attempt < 2 && loaded) {
      // Sensational wording ("shocking", "toxic"…) slipped in: ask once more for neutral words.
      if (!best) best = script;
      prompt = `${compactPrompt ? buildPrompt(input, true) : base}\n\nYour previous draft used the word "${loaded}", which is not neutral. Rewrite it as a balanced review in neutral words.`;
      continue;
    }
    if (!countError && words >= MIN_WORDS && words <= MAX_WORDS) return script;
    if (countError && attempt === 2 && !best) return script; // never fail the whole step over wording
    if (countError) {
      // A wrong count ("the five worst" with two on the label) is worse than a slightly long script: retry with the fix.
      prompt = `${compactPrompt ? buildPrompt(input, true) : base}\n\nYour previous draft was wrong: ${countError} Rewrite it with the real counts.`;
      continue;
    }
    // Keep the draft closest to a minute in case no retry lands in range.
    if (!best || Math.abs(words - 145) < Math.abs(wordCount(best) - 145)) best = script;
    prompt = `${compactPrompt ? buildPrompt(input, true) : base}

Your previous draft had ${words} words, which is ${words > MAX_WORDS ? "too long" : "too short"} for a 1-minute video. Rewrite it with between ${MIN_WORDS} and ${MAX_WORDS} words total (aim for 145).`;
  }
  if (best) return best;
  throw new Error("Could not write the script.");
}

/** The full spoken narration: every scene's voiceover line, in order. */
export function narration(script: VideoScript): string {
  return script.scenes
    .map((s) => s.voiceover.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ");
}

/** One line of Open Food Facts grades for prompts, or null if there is nothing to say. */
export function offFactsLine(off: {
  nutriscore: string | null;
  nova: number | null;
  green: string | null;
} | null): string | null {
  if (!off) return null;
  const parts = [
    off.nutriscore && `Nutri-Score ${off.nutriscore.toUpperCase()}`,
    off.nova && `NOVA group ${off.nova} of 4`,
    off.green && `Green-Score ${off.green === "a-plus" ? "A+" : off.green.toUpperCase()}`,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}
