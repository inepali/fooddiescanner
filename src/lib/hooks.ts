// Opening-line styles for the video script. The model used to copy the prompt's
// example ("Is this actually healthy?"), so every video opened the same way. Now
// code picks one style per script, rotating away from the last few used, and the
// prompt only shows that style.

export type HookStyleId = "shock" | "challenge" | "myth" | "store" | "story" | "verdict";

export type HookStyle = {
  id: HookStyleId;
  /** What the opening must do, for the prompt. */
  rule: string;
  /** Example lines (the model adapts, never copies). */
  examples: string[];
};

export const HOOK_STYLES: HookStyle[] = [
  {
    id: "shock",
    rule: "LABEL FACT: open with one notable, specific, TRUE fact from this label (what comes first, how long or short the list is, where an ingredient sits). It can be good news or a concern; pick whichever is most notable, not whichever sounds worse. A calm statement, not a question, with no alarm words.",
    examples: ["Oats come first on this label. Sugar comes third.", "Twenty-three ingredients. Let's go through them fairly."],
  },
  {
    id: "challenge",
    rule: "CHALLENGE: open by putting the viewer on the spot about their own choice or a guess (would they buy it, pack it, guess an ingredient's position).",
    examples: ["Would you pack this in a lunchbox? Let's read it first.", "Guess what's listed right after the oats."],
  },
  {
    id: "myth",
    rule: "CLAIM CHECK: open by quoting a front-of-pack claim or a common belief about this kind of product, then say you'll check it against the ingredient list. Stay open to it holding up: the claim may well be fair. Neutral, never accuse the brand.",
    examples: ["The front says 'whole grain'. Let's see how much.", "People call this the smart snack. Let's check the label."],
  },
  {
    id: "store",
    rule: "STORE ANGLE: open with where it is sold or how often people buy it (a weekly staple, a best-seller, the snack aisle), then \"I flipped it over.\" Never invent sales figures or rankings.",
    examples: ["A cart staple at every warehouse store. I flipped it over.", "You've walked past this a hundred times. Here's the back."],
  },
  {
    id: "story",
    rule: "STORY: open first-person, in one or two short lines: you buy or see this often, so you read the whole label, curious rather than alarmed.",
    examples: ["I buy this all the time. So I finally read the whole label.", "This was in my cart, so I read the back before checkout."],
  },
  {
    id: "verdict",
    rule: "SUMMARY FIRST: open with a balanced one-line summary in words (never a number) that names one strength and one thing worth knowing, as the scoring rubric sees it.",
    examples: ["Some real strengths here, and one ingredient worth knowing.", "A short, simple label, with one thing to keep in mind."],
  },
];

export function hookStyle(id: string | undefined): HookStyle | undefined {
  return HOOK_STYLES.find((h) => h.id === id);
}

/** Picks a style not used in the last three scripts (newest first). */
export function pickHookStyle(recent: string[] = [], rand: () => number = Math.random): HookStyle {
  const avoid = new Set(recent.slice(0, 3));
  const pool = HOOK_STYLES.filter((h) => !avoid.has(h.id));
  const from = pool.length ? pool : HOOK_STYLES;
  return from[Math.min(from.length - 1, Math.floor(rand() * from.length))];
}

/** The tired openers every script used to start with. */
const BANNED_OPENING = /^\W*(?:(?:so|okay|ok|hey|guys)[,!.\s]+)*(?:healthy\b|every ingredient explained|[^.?!]{0,60}\bevery ingredient explained|looks healthy|is (?:this|it|that)\b[^.?!]{0,40}\bhealthy\b|is [^.?!]{0,40}\bactually healthy\b|but is it healthy)/i;

export function hasBannedOpening(firstLine: string): boolean {
  return BANNED_OPENING.test(firstLine.trim());
}
