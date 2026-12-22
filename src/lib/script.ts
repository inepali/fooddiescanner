import { generateText, TOO_LONG, type LlmImage } from "./llm.ts";
import { DEFAULT_TONE, TONES, parseTone, type Tone } from "./tones.ts";
import { MAX_WORDS, MIN_WORDS, TARGET_WORDS, VIDEO_RANGE, spokenSeconds } from "./video-length.ts";
import { dropFalseFirst, falseFirstClaim, leadFacts, sentences } from "./label-facts.ts";
import { missingFact, parseOfficialCheck, pickFacts, saysAgency, type OfficialCheck, type OfficialFact } from "./references.ts";
import { HOOK_STYLES, hasBannedOpening, hookStyle, pickHookStyle, type HookStyle, type HookStyleId } from "./hooks.ts";

export { DEFAULT_TONE, TONES, parseTone, type Tone };
export { MAX_WORDS, MIN_WORDS, TARGET_WORDS };

// A 65-75 s vertical social video, split into scenes. Each scene carries a visual
// prompt (for an image-to-video model such as fal.ai) and its voiceover line.
//
// Structure (straight talk): the finding as the hook, then the best ingredients explained
// (pros), the worst explained (cons), the health points to know, then the verdict, a closing
// question and a short "follow for the next scan". Direct but fair: one standard for every
// product, no loaded words and no spoken score (the score is on screen).
// Length (Dec 2026): past one minute, so videos qualify for TikTok Creator Rewards. The opening
// still states the finding first: TikTok Studio showed most viewers leaving at 0:01 when it didn't.
// The word limit is enforced in code (trimToLimit).

export type Section = "hook" | "good" | "fair" | "poor" | "outro";
export const SECTIONS: Section[] = ["hook", "good", "fair", "poor", "outro"];

/** `custom`: one of your saved lines (re-added on every take). `edited`: you changed it by hand, so code never rewrites it. */
export type VideoScene = { seconds: number; visual: string; voiceover: string; photo?: number; section?: Section; custom?: boolean; edited?: boolean };
/** Older scripts only: the product the model used to suggest scanning next. New scripts no longer pick one. */
export type NextScan = { product: string; why: string; teaser: string; store?: string; /** Products-to-scan list item. */ targetId?: string };
export type VideoScript = {
  title: string;
  scenes: VideoScene[];
  next?: NextScan;
  /** Opening style used (hooks.ts), so the next script picks a different one. */
  hook?: HookStyleId;
  /** Big text on the first 3 seconds of the video (6 words at most, no numbers). */
  onScreenHook?: string;
  /** What a viewer would type into TikTok search (3-6 words), spoken in the hook and reused in captions. */
  searchPhrase?: string;
  /** The FDA/EFSA facts this script was given (or that the lookup failed), shown under the script in the app. */
  officialCheck?: OfficialCheck;
};

export type ScriptInput = {
  productName: string | null;
  overall: number;
  allergens: string[];
  ingredients: { name: string; score: number; reason: string | null }[];
  /** Open Food Facts cross-check, when the product was matched. */
  offFacts?: string | null;
  /** Official FDA/EFSA facts for ingredients on this label (references.ts). */
  officialCheck?: OfficialCheck;
  /** Photos of the real product sent with the request, numbered from 1 in the prompt. */
  photos?: LlmImage[];
  tone?: Tone;
  /** Opening style for this script; picked by createScript when not set. */
  hookStyle?: HookStyle;
  /** Opening styles of the last few scripts (newest first), so the pick rotates. */
  recentHooks?: string[];
};

/** A spoken opening longer than this can't land before people swipe. */
const MAX_OPENING_WORDS = 12;

export type Group = "good" | "fair" | "poor";

/** Green 60+, yellow 40-59, red under 40 (the report's colors, with the two greens merged). */
export function groupFor(score: number): Group {
  return score >= 60 ? "good" : score >= 40 ? "fair" : "poor";
}

export type Candidate = { name: string; reason: string | null; position: number };

const TRIVIAL = /^(water|filtered water|purified water|spring water|carbonated water)$/i;

/** How many best and worst ingredients a video explains. Shorter labels get fewer. */
export const LIST_SIZE = 3;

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
  /** The best ingredients overall (whatever their group) and the worst, LIST_SIZE each at most, each with its group. */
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
  // Up to LIST_SIZE each, and only ingredients that really belong there: "best" is only good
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

/** The agency facts a script gets: the worst ingredients' first, then the best ones'. A limit on a good ingredient is never pushed as a warning. */
export function factsFor(check: OfficialCheck | undefined, ings: ScriptInput["ingredients"], max = 8): OfficialFact[] {
  const c = pickCandidates(ings);
  const good = new Set(ings.filter((x) => groupFor(x.score) === "good").map((x) => x.name));
  const facts = (check?.facts ?? []).map((f) => (good.has(f.ingredient) ? { ...f, useful: false } : f));
  return pickFacts(facts, [...c.worst, ...c.best].map((x) => x.name), max);
}

/** How every prompt explains the agency facts, so both video types follow the same rules. */
export const AGENCY_RULES = `Say "the FDA" for FDA and "Europe's food safety agency" for EFSA (viewers don't know the letters). Never stretch a fact beyond what it says. A daily limit is NOT a finding about this product: labels don't say how much is in it, so never say or hint that a serving goes over the limit. An FDA listing or "GRAS" is not worth airtime by itself.`;

function overallFeel(overall: number): string {
  return overall >= 70 ? "mostly on the good side" : overall >= 45 ? "a mixed bag" : "mostly on the concerning side";
}

/** Estimated spoken seconds for a script. */
export function estimatedSeconds(script: VideoScript): number {
  return spokenSeconds(wordCount(script));
}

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
  const concerning = i.overall < 60;
  const nb = c.best.length;
  const nw = c.worst.length;
  const B = countWord(nb);
  const W = countWord(nw);
  const best = nb === 1 ? "the best ingredient" : `the ${B} best ingredients`;
  const worst = nw === 1 ? "the worst ingredient" : `the ${W} worst ingredients`;
  const tagged = (list: (Candidate & { group: Group })[]) =>
    list.length === 0
      ? "(none)"
      : list.map((x) => `- ${x.name} [${x.group}] (#${x.position} on the label)${x.reason ? `: ${x.reason.slice(0, 160)}` : ""}`).join("\n");
  const facts = leadFacts(i.ingredients);
  const first = i.ingredients[0]?.name;
  const hook = i.hookStyle ?? HOOK_STYLES[0];
  const official = factsFor(i.officialCheck, i.ingredients);
  const mustSay = official.filter((f) => f.useful);
  const countNote =
    nb < LIST_SIZE || nw < LIST_SIZE
      ? `\nCOUNTS FOR THIS LABEL: this video covers ${nb === 0 ? "NO best ingredients" : best} and ${nw === 0 ? "NO worst ingredients" : worst}. Never say any other count. ${nw === 0 ? "Nothing on this label is fair or poor: never say \"worst\" and never invent a concern. " : ""}${nb === 0 ? "Nothing on this label is on the good side: never invent a benefit. " : ""}With fewer ingredients to cover, spend more time on each one (what it is, why it is in there, how it is made) without padding${i.ingredients.length <= 3 ? ", and say that a short ingredient list is itself worth noticing" : ""}.\n`
      : "";

  return `You write ${VIDEO_RANGE} second vertical (9:16) videos for TikTok, Instagram Reels and YouTube Shorts that read a packaged food's ingredient label and explain it: what each key ingredient is, why it is in there, and its pros and cons, then the health points to know before eating it. The video must run past one minute. Most viewers swipe away within the first second, so it opens with the most notable finding and nothing is said before it. You are honest and fair: you neither sell nor attack the product, and you never say or show any numeric score (the video shows the score on screen).

TONE: ${tone.prompt}
${long ? `\nLONG LABEL: this product lists ${i.ingredients.length} ingredients. Do not try to cover them all and do not deliberate over the rest: use only the ones listed below, say once that the list is long, and answer straight away with the JSON.\n` : ""}${countNote}
FACTS
- Product: ${i.productName ?? "unnamed product"}
- Overall by our rubric (say it in words, never as a number): ${overallFeel(i.overall)}
- Allergens on the label: ${i.allergens.join(", ") || "none stated"}
- Ingredients on the label: ${i.ingredients.length} (${c.counts.good} good, ${c.counts.fair} fair, ${c.counts.poor} poor)
- Listed FIRST on the label: ${first ?? "unknown"}. Only this one may be called the first, top or main ingredient. Ingredients are listed by amount, so a low position means less of it.
${facts.length ? `- Strong true facts to open with: ${facts.map((f) => `"${f}"`).join("; ")}\n` : ""}${i.offFacts ? `- Open Food Facts says: ${i.offFacts}. Use only as supporting evidence; NOVA group 4 may be said as "ultra-processed". Never make it the headline.\n` : ""}
${nb === 0 ? "THE BEST ingredients" : nb === 1 ? "THE BEST ingredient" : `THE ${B.toUpperCase()} BEST ingredients`} on this label, best first (group in brackets; never say the group or any score out loud):
${tagged(c.best)}

${nw === 0 ? "THE WORST ingredients" : nw === 1 ? "THE WORST ingredient" : `THE ${W.toUpperCase()} WORST ingredients`} on this label, worst first:
${tagged(c.worst)}
${official.length ? `
OFFICIAL REFERENCES (from the FDA and EFSA databases; these are the ONLY agency facts you may state):
${official.map((f) => `- ${f.useful ? "[SAY ONE OF THESE] " : ""}${f.ingredient}: ${f.text}.`).join("\n")}
${mustSay.length ? "REQUIRED: put exactly one of the facts marked [SAY ONE OF THESE] in the cons or health points, in one short sentence that names the agency out loud and uses the ingredient's label name. It may be about an ingredient outside the best and worst lists.\n" : ""}${AGENCY_RULES}
` : ""}
Return ONLY a JSON object (no markdown fences) shaped like:
{ "title": string, "onScreenHook": string, "searchPhrase": string, "scenes": [ { "section": "hook" | "good" | "fair" | "poor" | "outro", "seconds": integer, "visual": string, "voiceover": string${photoCount ? ', "photo": integer' : ""} } ] }

STRUCTURE (in this order, 7 to 12 scenes; one scene per ingredient is fine; "seconds" adding up to ${VIDEO_RANGE}):
1. "hook" (about 4 s): the first sentence is 10 words or fewer and states the finding as a flat statement that makes sense with no setup. OPENING STYLE FOR THIS VIDEO, ${hook.rule} In the style of ${hook.examples.map((e) => `"${e}"`).join(" or ")}, but written fresh from THIS product's facts: never copy an example and never invent a fact to fit the style. Then one short sentence naming the product the way people search for it and promising the full read ("Here's every key ingredient on Belvita Blueberry, good and bad."). NEVER open with "Let's read the label", "I flipped it over", "Is this healthy?", the product name alone or a greeting.
${nb === 0
    ? `2. "good" — PROS (about 5 s): nothing on this label is on the good side by our rubric. Say so honestly. Never invent a benefit.`
    : `2. "good" — PROS (about 18 s): ${best}, best first. For each: its name and where it sits on the label, what it is in plain words, why it is in this product, and one well-established advantage. No overselling: if an ingredient is simply basic, say it is basic.`}
${nw === 0
    ? `3. "fair" — CONS: skip. Nothing on this label is flagged by our rubric; say that plainly in the verdict instead of inventing a downside.`
    : `3. "fair" — CONS (about 22 s): ${worst}, in label order. For each: its name and where it sits on the label, what it is in plain words (give E-numbers and chemical names a plain nickname), why manufacturers use it (sweetness, texture, shelf life, color, cost), and the downside, stated straight. Add label-level downsides (ultra-processed, several added sugars, a very long list) only when the facts above support them.`}
4. "poor" — HEALTH POINTS TO KNOW (about 12 s): the one or two points that matter most for health. What established research or a major health body links them to ("is linked to", "may"), how much it takes to matter, and who should be most careful (kids, pregnancy, blood pressure, diabetes, heart health). Name a health body only when you are sure of what it says.${i.allergens.length ? ` Say the allergens on the label (${i.allergens.join(", ")}) in one plain line.` : ""} Do not repeat the cons.
5. "outro" (about 10 s): the verdict in ONE plain sentence, in words, that ${concerning ? "says plainly this lands on the lower side by our rubric, naming its main strength if it has one" : "says plainly this lands mostly on the good side by our rubric"}. Then ONE short personal take in first person, 10 words or fewer ("Would I buy it? As a treat, yes."). Then ONE short question people will answer differently ("Breakfast or dessert?", "Would you still buy it?"). Then a line of 8 words or fewer asking to follow for the next scan. The video MUST end with that question followed by that follow line. Never ask for likes and never mention the website.

KEEP PEOPLE WATCHING: end the pros with a 4-word-or-fewer handover ("Now the downsides.") and the cons with another ("What that means for you."). Pay each off right away. No cliffhangers, no "stay to the end".

STRAIGHT TALK, STILL FAIR:
- One standard for every product: judge only the ingredient list against the published Fooddie Scanner scoring rubric. Brand, price and packaging never change the review.
- Honest airtime: a mostly good label must sound mostly good; a mostly concerning one must sound that way. Never inflate a small concern or play a real one down.
- Say what it is, plainly ("this is ultra-processed", "this one is genuinely simple"). No hedging, no hype: never "toxic", "poison", "miracle" or "superfood".

CRAFT:
- Short, plain sentences, mostly 12 words or fewer. Speak to "you". Every sentence adds a fact; no filler, no recap, no repeating the product name more than three times.
- Label order is a real, checkable fact: "Sugar is number six. Ingredients are listed by amount."
- "title": a short, plain title (under 60 characters) that states the finding.
- "onScreenHook": the big text on the very first frame, 3 to 6 words, no digits: the finding, readable with the sound off, for example "Four kinds of added sugar" or "Only two ingredients". Never just the product name, and never "read the label", "read honestly" or "the back label".
- "searchPhrase": 3 to 6 lowercase words a viewer would type into TikTok search, for example "costco butter ingredients". Use the brand name printed biggest on the FRONT of the pack (belvita, not nabisco), no hashtags.
${photoCount
    ? `
${photoCount} photo${photoCount === 1 ? "" : "s"} of the actual product ${photoCount === 1 ? "is" : "are"} attached, numbered 1 to ${photoCount} in the order shown.
- Write each "visual" about what is really visible, and set "photo" to the number of the photo that scene should animate. Use every photo at least once; give the hook the photo that shows its finding best.
- Text printed on the packaging is marketing, not fact. The facts above are the facts.
- Do not name a brand unless it is clearly printed on the product.
`
    : ""}
RULES
- "visual": one concrete sentence for an image-to-video model (subject, setting, movement). The hook's visual must already be moving in its first frame, such as a hand turning the pack or a finger on the ingredient line. No on-screen text, no logos, no real people's names.
- LENGTH IS A HARD LIMIT: total narration across all scenes must be between ${MIN_WORDS} and ${MAX_WORDS} words (aim for about ${TARGET_WORDS}), so the video runs past one minute. Longer drafts are cut by code; shorter ones are sent back.
- Only talk about the ingredients listed above. Do not invent ingredients, studies or statistics. The only numbers allowed are label positions, counts given above, the official references above and guideline limits you are certain of.
- Health statements must be well established and phrased as what research says, not as a diagnosis. If you are not sure, leave it out. No disease claims about the product: no "causes cancer", "cures", "treats", "prevents" or "detox". Do not shame people for eating it.
- RUBRIC, NOT OPINION: never say or suggest the product is unsafe, dangerous, illegal, banned, contaminated or mislabeled.
- TALK ABOUT INGREDIENTS, NOT THE COMPANY: never suggest a brand is lying, misleading, hiding or tricking. Describe front-of-pack claims neutrally.
- Never tell viewers to stop buying or throw out a product. Never name or hint at the next product to be scanned.`;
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
  const onScreenHook = cleanOnScreenHook(data.onScreenHook);
  const searchPhrase = cleanSearchPhrase(data.searchPhrase);
  const officialCheck = parseOfficialCheck(data.officialCheck);
  return {
    title,
    scenes,
    ...(next ? { next } : {}),
    ...(hook ? { hook } : {}),
    ...(onScreenHook ? { onScreenHook } : {}),
    ...(searchPhrase ? { searchPhrase } : {}),
    ...(officialCheck ? { officialCheck } : {}),
  };
}

/** The first-frame text: one line, 6 words at most, no digits (the score ring shows the number). */
export function cleanOnScreenHook(v: unknown): string {
  if (typeof v !== "string") return "";
  const words = v.replace(/[\r\n]+/g, " ").replace(/\d+\s*\/\s*100\s*[,;]?/g, "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  return words.slice(0, 6).join(" ").slice(0, 48).trim();
}

/** A search phrase: lowercase words only, 2-6 of them. */
export function cleanSearchPhrase(v: unknown): string {
  if (typeof v !== "string") return "";
  const words = v.toLowerCase().replace(/#/g, "").replace(/[^\p{L}\p{N}' ]+/gu, " ").split(/\s+/).filter(Boolean);
  return words.length >= 2 ? words.slice(0, 6).join(" ") : "";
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

/** Short closing lines (follow/subscribe), used when the model's ending misses one. The question is the comment ask. */
export const CLOSERS = [
  "Follow for the next label check.",
  "Follow for the next scan.",
  "Subscribe for more honest label checks.",
  "Follow so you catch the next one.",
];
const ASKS_FOLLOW = /\b(follow|subscribe)\b/i;
/** A short "comment" call to action on its own, such as the old "Comment your answer.": replaced, not repeated. */
const BARE_CTA = /\s*(?:(?:comment|drop|tell me|let me know)[^.!?]{0,40}|(?:like and comment|comment and like)[^.!?]{0,30})[.!]?\s*$/i;

function closerFor(script: VideoScript): string {
  let h = 0;
  for (const ch of script.title) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CLOSERS[h % CLOSERS.length];
}

/** True when the words after the last question ask for a follow (or subscribe). */
export function hasClosingCta(text: string): boolean {
  if (!text.includes("?")) return false;
  const tail = text.slice(text.lastIndexOf("?") + 1);
  return ASKS_FOLLOW.test(tail);
}

/**
 * Every script must end on a question, then a short line asking to follow.
 * If the model forgot either, add it (a bare "Comment your answer." is swapped for the follow line).
 */
export function ensureHook(script: VideoScript): VideoScript {
  const last = script.scenes[script.scenes.length - 1];
  if (!last || last.edited) return script; // you wrote the ending yourself: leave it as is
  const text = last.voiceover.trim();
  let out = text;
  if (!hasClosingCta(out)) {
    if (!out.includes("?")) out = `${out} Would you still buy it?`;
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
  const { officialCheck: _fromModel, ...script } = result; // only our own lookup is ever saved
  const check = input.officialCheck;
  return { ...script, hook: style.id, ...(check ? { officialCheck: { ok: check.ok, facts: factsFor(check, input.ingredients) } } : {}) };
}

const FILLER_HOOK = /\b(read (?:the|this|it|honestly)|read before|back label|the label|the back|let'?s|ingredients? check|label check|pros and cons)\b/i;

/** On-screen text that names a topic instead of a finding ("Belvita: the back label"). */
export function isFillerHook(text: string | undefined, productName: string | null): boolean {
  const t = (text ?? "").trim();
  if (t.split(/\s+/).filter(Boolean).length < 2) return true;
  return FILLER_HOOK.test(t) || t.toLowerCase() === (productName ?? "").trim().toLowerCase();
}

/** Everything wrong with a draft, in words the model can act on. Empty when it is ready. */
export function scriptProblems(script: VideoScript, input: ScriptInput): string[] {
  const out: string[] = [];
  const opening = sentences(script.scenes[0]?.voiceover ?? "")[0]?.trim() ?? "";
  if (hasBannedOpening(script.scenes[0]?.voiceover ?? "")) {
    out.push(`The opening "${opening}" is setup, not a finding. Open with the finding itself. ${input.hookStyle?.rule ?? ""}`);
  } else if (opening.split(/\s+/).length > MAX_OPENING_WORDS) {
    out.push(`The first sentence is too long. Say the finding in 10 words or fewer.`);
  }
  if (isFillerHook(script.onScreenHook, input.productName)) out.push(`"onScreenHook" must state the finding in 3 to 6 words, not name the topic.`);
  const wrongFirst = falseFirstClaim(`${script.title}.\n${script.onScreenHook ?? ""}.\n${narration(script)}`, input.ingredients[0]?.name);
  if (wrongFirst) out.push(`"${wrongFirst}" is false: ${input.ingredients[0].name} is listed first.`);
  const loaded = loadedWord(script);
  if (loaded) out.push(`The word "${loaded}" is not neutral. Use neutral words.`);
  const counts = labelCounts(input.ingredients);
  const countError = wrongCount(script, counts.best, counts.worst);
  if (countError) out.push(`Wrong count: ${countError}`);
  const missing = missingFact(narration(script), factsFor(input.officialCheck, input.ingredients));
  if (missing) out.push(`It never names the agency behind an official fact. Add this to the cons or health points in one short sentence, and cut something else to stay inside the word limit: ${missing.ingredient}: ${missing.text}.`);
  const words = wordCount(script);
  if (words > MAX_WORDS || words < MIN_WORDS) {
    out.push(`It has ${words} words, which is ${words > MAX_WORDS ? "too long" : "too short"}. Write between ${MIN_WORDS} and ${MAX_WORDS} words in total (aim for ${TARGET_WORDS}).`);
  }
  return out;
}

/**
 * Makes sure a script fits the word limit by dropping whole sentences, least important first: extra
 * sentences in the middle (last ones first), then in the hook, then whole middle scenes. The opening
 * finding, the verdict, the closing question and the follow line always stay. A sentence naming the
 * FDA or EFSA goes last of all the extras.
 */
export function trimToLimit(script: VideoScript, max = MAX_WORDS): VideoScript {
  const rows = script.scenes.map((sc) => ({ sc, parts: sentences(sc.voiceover).map((x) => x.trim()).filter(Boolean) }));
  const count = () => rows.reduce((n, r) => n + r.parts.join(" ").split(/\s+/).filter(Boolean).length, 0);
  const locked = (r: (typeof rows)[number]) => Boolean(r.sc.custom || r.sc.edited);
  const lastRow = rows[rows.length - 1];
  const middle = rows.slice(1, -1).filter((r) => !locked(r));
  while (count() > max) {
    const wordy = middle.filter((r) => r.parts.length > 1).sort((a, b) => b.parts.join(" ").length - a.parts.join(" ").length)[0];
    if (wordy) {
      // The last sentence that doesn't carry an agency fact (never the scene's first, unless it's the only choice).
      const at = wordy.parts.findLastIndex((x, n) => n > 0 && !saysAgency(x));
      wordy.parts.splice(at > 0 ? at : saysAgency(wordy.parts[0]) ? wordy.parts.length - 1 : 0, 1);
      continue;
    }
    // Between the verdict (first sentence) and the closing question.
    const q = lastRow.parts.findLastIndex((x) => x.includes("?"));
    if (rows.length > 1 && !locked(lastRow) && q > 1) {
      lastRow.parts.splice(q - 1, 1);
      continue;
    }
    if (rows.length > 1 && !locked(rows[0]) && rows[0].parts.length > 1) {
      rows[0].parts.pop();
      continue;
    }
    const drop = middle.filter((r) => r.parts.length > 0);
    if (drop.length > 1) {
      drop[drop.length - 1].parts = []; // keep the main finding's scene, which comes first
      continue;
    }
    break;
  }
  const scenes = rows
    .filter((r) => r.parts.length > 0)
    .map((r) => {
      const voiceover = r.parts.join(" ");
      return voiceover === r.sc.voiceover.trim() ? r.sc : { ...r.sc, voiceover, seconds: Math.max(2, spokenSeconds(voiceover.split(/\s+/).length)) };
    });
  return { ...script, scenes };
}

/** Last safety net when the model never got it fully right: false claims out, a real hook in, and inside the word limit. */
export function finishScript(script: VideoScript, input: ScriptInput): VideoScript {
  const first = input.ingredients[0]?.name;
  const fact = leadFacts(input.ingredients)[0];
  const spokenFact = fact ? `${fact}${input.productName ? ` ${fact.endsWith("list") ? "on" : "in"} ${input.productName}` : ""}.` : "";
  const scenes = script.scenes
    .map((sc, n) => {
      const voiceover = dropFalseFirst(sc.voiceover, first);
      // Still opening with setup after three tries: open with the finding instead.
      if (n === 0 && spokenFact && (!voiceover || hasBannedOpening(voiceover))) return { ...sc, voiceover: spokenFact };
      return { ...sc, voiceover };
    })
    .filter((sc) => sc.voiceover);
  let onScreenHook = script.onScreenHook;
  if (fact && (isFillerHook(onScreenHook, input.productName) || falseFirstClaim(onScreenHook ?? "", first))) onScreenHook = fact;
  const title = falseFirstClaim(script.title, first) ? `${input.productName ?? "Ingredient"} label review` : script.title;
  return trimToLimit(ensureHook({ ...script, title, scenes: scenes.length ? scenes : script.scenes, ...(onScreenHook ? { onScreenHook } : {}) }));
}

async function writeScript(input: ScriptInput): Promise<VideoScript> {
  const counts = labelCounts(input.ingredients);
  let base = buildPrompt(input);
  let prompt = base;
  let photos = input.photos ?? [];
  let best: { script: VideoScript; problems: number } | null = null;
  let lastText = "";
  // Up to 3 tries: bad/empty output is retried as is; a draft with problems goes back with the list of what to fix.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      lastText = await generateText(prompt, photos);
    } catch (err) {
      // Out of room on a long label: try again with the short prompt (and fewer photos), instead of failing.
      if (err instanceof Error && err.message.startsWith(TOO_LONG) && attempt < 2) {
        photos = photos.slice(0, 1);
        base = buildPrompt({ ...input, photos }, true);
        prompt = base;
        continue;
      }
      if (best) break; // a usable draft is already in hand
      throw err instanceof Error ? new Error(err.message.replace(TOO_LONG, "")) : err;
    }
    let script: VideoScript;
    try {
      script = ensureHook(fixCounts(parseScript(lastText), counts.best, counts.worst));
    } catch (err) {
      if (attempt === 2 && !best) {
        const snippet = lastText.trim().replace(/\s+/g, " ").slice(0, 160);
        throw new Error(`${err instanceof Error ? err.message : "Bad script"}. The model said: "${snippet || "(nothing)"}"`);
      }
      continue;
    }
    const problems = scriptProblems(script, input);
    if (problems.length === 0) return script;
    if (!best || problems.length <= best.problems) best = { script, problems: problems.length };
    const draft = script.scenes.map((sc) => `[${sc.section ?? "line"}] ${sc.voiceover}`).join("\n");
    prompt = `${base}\n\nYOUR PREVIOUS DRAFT:\nonScreenHook: ${script.onScreenHook ?? "(none)"}\n${draft}\n\nFIX THESE and return the full JSON again:\n${problems.map((p) => `- ${p}`).join("\n")}`;
  }
  if (best) return finishScript(best.script, input);
  throw new Error("Could not write the script.");
}

/** The last question the video asks (its comment prompt), or null. */
export function closingQuestion(script: VideoScript): string | null {
  const text = narration(script);
  const q = text.lastIndexOf("?");
  if (q < 0) return null;
  const before = text.slice(0, q);
  const start = Math.max(before.lastIndexOf(". "), before.lastIndexOf("! "), before.lastIndexOf("? "));
  const out = text.slice(start < 0 ? 0 : start + 2, q + 1).trim();
  return out.length >= 6 && out.length <= 140 ? out : null;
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
