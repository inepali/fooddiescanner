import { generateText, TOO_LONG, type LlmImage } from "./llm.ts";
import { DEFAULT_TONE, TONES, parseTone, type Tone } from "./tones.ts";
import { MAX_WORDS, MIN_WORDS, TARGET_WORDS, spokenSeconds } from "./video-length.ts";
import { HOOK_STYLES, hasBannedOpening, hookStyle, pickHookStyle, type HookStyle, type HookStyleId } from "./hooks.ts";

export { DEFAULT_TONE, TONES, parseTone, type Tone };
export { MAX_WORDS, MIN_WORDS, TARGET_WORDS };

// A 25-40 s vertical social video, split into scenes. Each scene carries a visual
// prompt (for an image-to-video model such as fal.ai) and its voiceover line.
//
// Structure (straight talk): a hook, the PROS ("good" scenes), the CONS ("fair"),
// the HEALTH RISKS to know before eating it ("poor"), then the bottom line, a
// closing question and a short "follow for the next scan". The review is direct
// but fair: one standard for every product, honest airtime, no loaded words and
// no spoken score (the score is on screen). The AI never teases tomorrow's product.
// Short on purpose: new accounts lose viewers after ~20 s, so the verdict leads.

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
};

export type ScriptInput = {
  productName: string | null;
  overall: number;
  allergens: string[];
  ingredients: { name: string; score: number; reason: string | null }[];
  /** Open Food Facts cross-check, when the product was matched. */
  offFacts?: string | null;
  /** Official FDA/EFSA facts for ingredients on this label, one line each (references.ts). */
  officialFacts?: string[];
  /** Photos of the real product sent with the request, numbered from 1 in the prompt. */
  photos?: LlmImage[];
  tone?: Tone;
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

/** How many best and worst ingredients a video covers on a normal label. Shorter labels get fewer. Three keeps the video under 40 s. */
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
  const lines = (list: Candidate[]) =>
    list.length === 0
      ? "(none)"
      : list.map((x) => `- ${x.name} (#${x.position} on the label)${x.reason ? `: ${x.reason}` : ""}`).join("\n");

  const tagged = (list: (Candidate & { group: Group })[]) =>
    list.length === 0
      ? "(none)"
      : list.map((x) => `- ${x.name} [${x.group}] (#${x.position} on the label)${x.reason ? `: ${x.reason.slice(0, 160)}` : ""}`).join("\n");
  const concerning = i.overall < 60;

  // The video covers as many best/worst ingredients as the label really has (LIST_SIZE each at most).
  const nb = c.best.length;
  const nw = c.worst.length;
  const B = countWord(nb);
  const W = countWord(nw);
  const best = nb === 1 ? "the best ingredient" : `the ${B} best ingredients`;
  const worst = nw === 1 ? "the worst ingredient" : `the ${W} worst ingredients`;
  const short = nb < LIST_SIZE || nw < LIST_SIZE;
  const fewIngredients = nb + nw <= 4;
  const shortNote = short
    ? `\nCOUNTS FOR THIS LABEL: this video covers ${nb === 0 ? "NO best ingredients" : best} and ${nw === 0 ? "NO worst ingredients" : worst}, NOT ${countWord(LIST_SIZE)} and ${countWord(LIST_SIZE)}. ${nw === 0 ? "Nothing on this label is fair or poor, so there is nothing to warn about: never say \"worst\", \"worse\" or \"I'd worry about\", and never invent a concern. " : ""}${nb === 0 ? "Nothing on this label is on the good side: never invent a benefit. " : ""}Use exactly these numbers everywhere (hook, signposts, transitions). Never say any count that does not match the two lists below, and never call the same ingredient both good and bad.${fewIngredients ? ` With so few ingredients to cover, spend more time on each one (what it is, why it is in there, where it sits on the label) without padding${i.ingredients.length <= 3 ? ", and say that a short ingredient list is itself worth noticing" : ""}.` : ""}\n`
    : "";
  const bestHeader = nb === 0 ? "THE BEST ingredients" : nb === 1 ? "THE BEST ingredient" : `THE ${B.toUpperCase()} BEST ingredients`;
  const worstHeader = nw === 0 ? "THE WORST ingredients" : nw === 1 ? "THE WORST ingredient" : `THE ${W.toUpperCase()} WORST ingredients`;
  const hook = i.hookStyle ?? HOOK_STYLES[0];
  const hookExamples = hook.examples.map((e) => `"${e}"`).join(" or ");
  const prosStep =
    nb === 0
      ? `2. "good" — PROS (1 short scene, about 4 s): nothing on this label is on the good side by our rubric. Say so honestly in one or two lines. Never invent a benefit.`
      : `2. "good" — PROS (1 scene, about 7 s): ${best.toUpperCase()}, best first: each one's name and one well-established advantage in plain words ("a source of fiber", "real whole grain, listed first"). No overselling: no "superfood", no "super healthy"; if an ingredient is simply basic, say it is basic.`;
  const consStep =
    nw === 0
      ? `3. "fair" — CONS: skip this section. Nothing on this label is flagged by our rubric: say that plainly in the bottom line instead of inventing a downside.`
      : `3. "fair" — CONS (1 scene, about 8 s): the disadvantages, stated straight, one short sentence per ingredient. Cover ${worst} in label order: where each sits on the label (how much of it there is, since ingredients are listed by amount) and why it is in this kind of product (sweetness, texture, shelf life, color, cost). Add label-level downsides only when the facts above support them (for example ultra-processed by NOVA, a very long ingredient list, sugar or salt near the top). No countdown, no dramatic reveal.`;
  const risksStep =
    nw === 0
      ? `4. "poor" — HEALTH RISKS: ${i.allergens.length ? `no ingredient is flagged, but say the allergens on the label plainly (${i.allergens.join(", ")}) and that people with those allergies should check before eating.` : "skip this section."}`
      : `4. "poor" — HEALTH RISKS TO KNOW (1 scene, about 9 s): the one or two points that matter most, what people should be aware of before they eat this. For the flagged ingredients that matter most for health, say what the established research or a major health body links it to (for example "high added sugar is linked to weight gain and tooth decay", "the WHO advises limiting added sugars"), how much it takes to matter, and WHO should be most careful (kids, pregnancy, high blood pressure, diabetes, heart health, people watching sodium or sugar). Name a health body (FDA, WHO, American Heart Association) only when you are sure of what it says. Use "is linked to", "may" and "can" where the evidence is not settled, and say plainly when experts disagree or evidence is limited.${i.allergens.length ? ` Also say the allergens on the label (${i.allergens.join(", ")}) in one plain line.` : ""} Do not repeat what the CONS already said: cons are what is in it, health risks are what it can mean for your body.`;

  const longNote = long
    ? `\nLONG LABEL: this product lists ${i.ingredients.length} ingredients. Do NOT try to cover them all and do not deliberate over the rest: use only the ingredients listed in the two lists below, say once that the list is long (\"a very long ingredient list\"), and answer straight away with the JSON.\n`
    : "";

  return `You write 25-40 second vertical (9:16) videos for TikTok, Instagram Reels and YouTube Shorts that give people a straight-talk review of a packaged food's ingredient label: the pros, the cons, and the health risks to know BEFORE they eat it. You are honest and fair: you neither sell nor attack the product, and you never say or show any numeric score (the video shows the score on screen).

TONE: ${tone.prompt}

${longNote}${shortNote}
FACTS
- Product: ${i.productName ?? "unnamed product"}
- Overall by our rubric (say it in words, never as a number): ${overallFeel(i.overall)}
- Allergens on the label: ${i.allergens.join(", ") || "none stated"}
- Ingredients on the label: ${i.ingredients.length} (${c.counts.good} good, ${c.counts.fair} fair, ${c.counts.poor} poor)
${i.offFacts ? `- Open Food Facts says: ${i.offFacts}. Use only as supporting evidence inside the pros, cons or health risks (for example, NOVA group 4 means ultra-processed), never as the headline. Say each of these by name exactly once, in the section where it fits (for example \"Nutri-Score D\", \"NOVA group 4\", \"Green-Score B\"), because the video shows a badge for it the moment you say it.\n` : ""}
${i.officialFacts?.length ? `OFFICIAL REFERENCES (from the FDA and EFSA databases; these are the ONLY agency facts you may state):
${i.officialFacts.map((f) => `- ${f}`).join("\n")}
Use them in the cons or health risks where they fit, naming the agency out loud ("The FDA lists it as a flavor enhancer", "EFSA's safe daily limit is..."). Say limits in plain words a viewer can picture. Never state any other FDA or EFSA position, and never stretch these beyond what they say.

` : ""}${bestHeader} on this label, best first (group in brackets; never say the group or any number out loud):
${tagged(c.best)}

${worstHeader} on this label, worst first:
${tagged(c.worst)}

Return ONLY a JSON object (no markdown fences) shaped like:
{ "title": string, "onScreenHook": string, "searchPhrase": string, "scenes": [ { "section": "hook" | "good" | "fair" | "poor" | "outro", "seconds": integer, "visual": string, "voiceover": string${photoCount ? ', "photo": integer' : ""} } ] }

STRAIGHT TALK, STILL FAIR (this matters more than anything else in the video):
- One standard for every product: judge only the ingredient list against the published Fooddie Scanner scoring rubric. Brand, price, popularity, packaging and front-of-pack claims never change the review, in either direction.
- Honest airtime: pros, cons and risks each get time in proportion to what is really on the label. A mostly good label must sound mostly good; a mostly concerning one must sound that way. Never inflate a small concern, and never play a real one down to sound nice.
- Be direct about real risks. Do not bury them in hedges: if the evidence is solid, say it plainly; if it is not settled, say "may" once and move on.
- Say what it is, plainly: call a product what it is ("this is ultra-processed", "this is mostly sugar", "this one is genuinely simple"). No softening, no corporate hedging, no "it depends" without saying on what.
- Give a clear call: tell people straight who should skip it or limit it and why, for example "If you're watching sodium, skip this one." or "I'd keep this to a treat for kids." Back every call with a fact from the label.
- Accurate, not hype: no words that overstate the facts in either direction, such as "toxic", "poison", "miracle" or "superfood".

STORY PLAN: hook, then pros, then cons, then health risks, then the bottom line. ${
    concerning
      ? "BOTTOM LINE FOR THIS PRODUCT: by the scoring rubric, this ingredient list sits on the lower side. Say that plainly in words, attributed to the rubric (\"by our scoring rubric\", \"on our scale\"), and name its main strength in the same breath if it has one."
      : `BOTTOM LINE FOR THIS PRODUCT: by the scoring rubric, this ingredient list is mostly on the good side. Say so plainly, attributed to the rubric, and let the pros get a little more time.${nw === 0 ? "" : " Still give the cons and health risks their honest, proportionate time."}`
  }

STRUCTURE (in this order, 5 to 7 scenes, "seconds" adding up to 25-40; the signposts below are woven into these scenes, they are not extra scenes):
1. "hook" (about 3 s): OPENING STYLE FOR THIS VIDEO, ${hook.rule} In the style of ${hookExamples}, but written fresh for THIS product and in the straight-talk tone: never copy an example word for word, and never invent a fact to fit the style. The first sentence is 10 words or fewer and is said in the first two seconds, and it names the brand and product the way people search for it (\"Costco's Kirkland butter\", \"Oreo cookies\"), because TikTok search reads the speech. Lead with the most surprising true fact, not the setup. NEVER start with "Healthy", "Is this healthy?", "Is this actually healthy?", "Looks healthy" or any one-word question. Never open by announcing the format or the counts, and never with "Every ingredient explained". Do not mention a score.
${prosStep}
${consStep}
${risksStep}
5. "outro" (about 7 s): the BOTTOM LINE in ONE plain sentence with the honest verdict in words (no number), attributed to the rubric. Then ONE short personal take in first person, 10 words or fewer, that follows from that verdict, such as "Would I buy it? Yes, but not every day." Then ONE short question people will answer differently, that invites comments without leading the answer, such as "Would you still buy it?" or "Is this in your cart?". Then a closing line of 8 words or fewer that asks viewers to follow (or subscribe) for the next scan, for example "Follow for the next label check." Never ask for likes, never rattle off "Like, comment and subscribe!", never mention the website, and never say or hint which product comes next. The video MUST end with that question followed by that short closing line.
Cover exactly the ingredients in the two lists above, no more and no fewer, and use their real counts.

KEEP PEOPLE WATCHING (signposts, not cliffhangers). Viewers drop off fast, so plant two neutral signposts of 4 words or fewer. Count time at about 2.5 spoken words per second:
- Near 0:10: the end of the pros points to the cons in plain words, for example "Now the downsides." Name no ingredient and no number in it.
- Near 0:20: the end of the cons points to the health side, for example "What that means for you."
Pay each signpost off right away. A signpost must never promise something the video does not deliver, and must not be clickbait or a scare tactic. Plan the scene lengths so a scene boundary lands near 0:10 and near 0:20.

CRAFT:
- Built on TRUE, notable facts about this label. Never open with "Hey guys" or "Today I'm looking at".
- Plain words beat jargon: if you name a rating such as Nutri-Score or NOVA group, say what it means right after ("NOVA group 4. That means ultra-processed."). E-numbers and chemical names get a plain-words nickname ("a flavor booster called E621").
- Label order is a real, checkable fact: "Sugar is number two. Ingredients are listed by amount, so that's a lot."
- Rhythm: short, plain sentences, mostly 10 words or fewer. Speak to "you". No filler, no throat-clearing, no jokes, no repeating the product name more than twice.
- "title": a short, plain title (under 60 characters) that says what the video delivers, such as "This cereal: pros, cons and health risks". No alarm words.
- "onScreenHook": the big text shown over the first 3 seconds, 6 words or fewer, no numbers, no alarm words. It names the product and the angle, for example "Costco butter: not just cream?" or "Oreo label, read honestly".
- "searchPhrase": 3 to 6 lowercase words a viewer would type into TikTok search to find this video, for example "costco butter ingredients" or "is oreo healthy". Brand and product type, no hashtags.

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
- LENGTH IS A HARD LIMIT: the whole video is 25-40 seconds. Total narration across all scenes must be between ${MIN_WORDS} and ${MAX_WORDS} words (aim for about ${TARGET_WORDS}), and "seconds" must add up to 25-40. Be concise: cut anything that is not a finding. The signposts and the closing question count toward this total.
- Only talk about ingredients listed above. Do not invent ingredients, studies or statistics. The only numbers allowed are label positions and widely published guideline limits you are certain of.
- Health statements must be well established, consistent with the note shown for that ingredient, and phrased as what research or health bodies say ("is linked to", "may", "can raise"), not as a diagnosis. If you are not sure a benefit or risk is well established, leave it out.
- No disease claims about the product itself: no "causes cancer", "cures", "treats", "prevents", "detox" or weight-loss promises. Do not shame people for eating it.
- RUBRIC, NOT OPINION: the verdict and which ingredients are flagged come from the published scoring rubric ("by our rubric", "on our scale"). Never say or suggest the product is unsafe, dangerous, illegal, banned, contaminated or mislabeled.
- TALK ABOUT INGREDIENTS, NOT THE COMPANY: never say or suggest a brand is lying, misleading, hiding, tricking, cheating or doesn't care about people. Describe front-of-pack claims neutrally ("the front says 'natural'; here's the ingredient list") and let viewers decide.
- Never tell viewers to stop buying, boycott or throw out a specific product. Never name or hint at the next product to be scanned.`;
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
  return {
    title,
    scenes,
    ...(next ? { next } : {}),
    ...(hook ? { hook } : {}),
    ...(onScreenHook ? { onScreenHook } : {}),
    ...(searchPhrase ? { searchPhrase } : {}),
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
      script = ensureHook(fixCounts(parseScript(lastText), counts.best, counts.worst));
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
    // Keep the draft closest to the target in case no retry lands in range.
    if (!best || Math.abs(words - TARGET_WORDS) < Math.abs(wordCount(best) - TARGET_WORDS)) best = script;
    prompt = `${compactPrompt ? buildPrompt(input, true) : base}

Your previous draft had ${words} words, which is ${words > MAX_WORDS ? "too long" : "too short"} for a 25-40 second video. Rewrite it with between ${MIN_WORDS} and ${MAX_WORDS} words total (aim for ${TARGET_WORDS}).`;
  }
  if (best) return best;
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
