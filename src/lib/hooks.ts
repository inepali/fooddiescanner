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

// Every style states a finding in its first words; they differ only in the angle. Styles that
// opened with setup ("I flipped it over", "Let's check the label") lost viewers at 0:01.
export const HOOK_STYLES: HookStyle[] = [
  {
    id: "shock",
    rule: "LABEL FACT: state the most surprising TRUE fact from this label (what is listed first, how many sugars, how short the list is). Good news or a concern, whichever is most notable. A calm statement, no alarm words.",
    examples: ["Four kinds of added sugar in one biscuit.", "Two ingredients. That's the whole label."],
  },
  {
    id: "challenge",
    rule: "YOUR CHOICE: put the finding and the viewer's own habit in one line, with \"you\" or \"your\".",
    examples: ["Your kid's lunchbox snack lists sugar before fruit.", "You're paying extra for these same three ingredients."],
  },
  {
    id: "myth",
    rule: "CLAIM VS LABEL: put what the front of the pack or common belief says right next to what the list shows, in one breath. Neutral, never accuse the brand. If the claim holds up, say so.",
    examples: ["The front says whole grain. The list says four sugars.", "People fear this one. It has two ingredients."],
  },
  {
    id: "store",
    rule: "STORE ANGLE: name the store or brand and the finding in the same sentence. Never invent sales figures or where it is sold.",
    examples: ["Costco's butter is just cream and flavoring.", "This Aldi bread has more fiber than sugar."],
  },
  {
    id: "story",
    rule: "FIRST PERSON: one line, what you found, already found. Start with \"I\" and reach the finding by the fifth word. Never claim you bought, ate or tested it.",
    examples: ["I counted four sugars on this label.", "I found one ingredient here. Milk."],
  },
  {
    id: "verdict",
    rule: "VERDICT FIRST: say what this product really is, in plain words, the way you would tell a friend. Never a number, and never vague (\"some strengths, one concern\").",
    examples: ["This breakfast biscuit is closer to a cookie.", "This is about as simple as bread gets."],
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

/** Openers that delay the finding: "Let's read the label", "I flipped the box over", "Here's what to know". */
const SETUP_OPENING = /\b(?:let'?s (?:read|check|see|look|go|find)|i flipped|flip(?:ped)? (?:it|the \w+) over|here'?s (?:the back|what)|read(?:ing)? the (?:whole |back )?label|guess what|what to know|before you (?:eat|take|buy))\b/i;

/** The tired openers every script used to start with. */
const BANNED_OPENING = /^\W*(?:(?:so|okay|ok|hey|guys)[,!.\s]+)*(?:healthy\b|every ingredient explained|[^.?!]{0,60}\bevery ingredient explained|looks healthy|is (?:this|it|that)\b[^.?!]{0,40}\bhealthy\b|is [^.?!]{0,40}\bactually healthy\b|but is it healthy)/i;

export function hasBannedOpening(firstLine: string): boolean {
  const line = firstLine.trim();
  return BANNED_OPENING.test(line) || SETUP_OPENING.test(line.split(/(?<=[.!?])\s/).slice(0, 2).join(" "));
}
