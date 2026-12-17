// The disclaimer that goes with every video: burned into its last seconds and added to every post caption.
// Pure (no imports), so the browser, the server and the render worker can all use it.

export const VIDEO_DISCLAIMER =
  "Disclaimer: This video is for general education only and is not medical, nutritional, or legal advice. " +
  "Scores are Fooddie Scanner's opinion of the ingredient list, based on publicly available labels and information at the time of recording. " +
  "Brand names and trademarks belong to their owners; no affiliation or endorsement is implied. " +
  "Inclusion does not mean a product is unsafe or illegally labeled. " +
  "Ingredients and packaging can change, so always check the current label.";

/**
 * One-line version burned into short videos (TikTok, Reels, Shorts) instead of the full card, so
 * the video can loop cleanly. Covers the same points: education only, opinion of the public label
 * at recording time, products change, brands belong to their owners.
 */
export const VIDEO_DISCLAIMER_SHORT =
  "Education only, not medical advice. Our opinion of the public label at time of recording; products can change. Brands belong to their owners.";

/** Short note for TikTok and Instagram captions; the full disclaimer goes in a pinned comment. */
export const CAPTION_DISCLAIMER_SHORT = "Education only, not medical advice. Full disclaimer in the pinned comment.";

/** How long the disclaimer card stays on screen at the end of the video. */
export const DISCLAIMER_SECONDS = 5;

export type DisclaimerPlatform = "tiktok" | "instagram" | "youtube";

/** The comment to post and pin under TikTok and Instagram videos: the full disclaimer, plus the data credit when used. */
export function pinnedComment(credit?: string | null): string {
  return [VIDEO_DISCLAIMER, credit?.trim() ?? ""].filter(Boolean).join("\n\n");
}

/** Short notes older captions used in place of the full disclaimer; swapped out when posting. */
const LEGACY_NOTES = [
  /Our opinion of the ingredient list, for information only\. Not medical advice\.?/i,
];

/** Data credit lines that should stay last in a caption (the disclaimer goes before them). */
const CREDIT = /^(Grades and nutrition data|Product data):/im;

/**
 * Makes sure a caption carries the full disclaimer exactly once: replaces an older
 * short note, or adds it before the data credit (or at the end).
 */
export function withDisclaimer(description: string): string {
  const text = description.trim();
  if (text.includes(VIDEO_DISCLAIMER)) return text;
  for (const old of LEGACY_NOTES) {
    if (old.test(text)) return text.replace(old, VIDEO_DISCLAIMER);
  }
  const credit = CREDIT.exec(text);
  if (credit) {
    const before = text.slice(0, credit.index).trim();
    return [before, VIDEO_DISCLAIMER, text.slice(credit.index)].filter(Boolean).join("\n\n");
  }
  return text ? `${text}\n\n${VIDEO_DISCLAIMER}` : VIDEO_DISCLAIMER;
}

/**
 * The caption note a platform gets: YouTube keeps the full disclaimer in its description;
 * TikTok and Instagram get the short note (the full text goes in the pinned comment).
 * Replaces whichever version is there, so older saved copy is upgraded when posting.
 */
export function withPlatformDisclaimer(description: string, platform: DisclaimerPlatform): string {
  if (platform === "youtube") {
    return withDisclaimer(description.replace(CAPTION_DISCLAIMER_SHORT, VIDEO_DISCLAIMER));
  }
  const text = description.trim();
  if (text.includes(CAPTION_DISCLAIMER_SHORT)) return text.replace(VIDEO_DISCLAIMER, "").replace(/\n{3,}/g, "\n\n").trim();
  if (text.includes(VIDEO_DISCLAIMER)) return text.replace(VIDEO_DISCLAIMER, CAPTION_DISCLAIMER_SHORT);
  for (const old of LEGACY_NOTES) {
    if (old.test(text)) return text.replace(old, CAPTION_DISCLAIMER_SHORT);
  }
  const credit = CREDIT.exec(text);
  if (credit) {
    const before = text.slice(0, credit.index).trim();
    return [before, CAPTION_DISCLAIMER_SHORT, text.slice(credit.index)].filter(Boolean).join("\n\n");
  }
  return text ? `${text}\n\n${CAPTION_DISCLAIMER_SHORT}` : CAPTION_DISCLAIMER_SHORT;
}

/** Index just after the disclaimer (full, short or legacy) in `text`, or -1. Used to place the public link. */
export function disclaimerEnd(text: string): number {
  const full = text.indexOf(VIDEO_DISCLAIMER);
  if (full >= 0) return full + VIDEO_DISCLAIMER.length;
  const short = text.indexOf(CAPTION_DISCLAIMER_SHORT);
  if (short >= 0) return short + CAPTION_DISCLAIMER_SHORT.length;
  const note = /not medical advice\.?/i.exec(text);
  return note ? note.index + note[0].length : -1;
}

/**
 * Puts a hashtag line on its own paragraph just above the disclaimer (full or legacy),
 * or at the end when there is no disclaimer. Does nothing without tags.
 */
export function withHashtagsBeforeDisclaimer(text: string, tags: string): string {
  const body = text.trim();
  const line = tags.trim();
  if (!line) return body;
  let at = body.indexOf(VIDEO_DISCLAIMER);
  if (at < 0) at = body.indexOf(CAPTION_DISCLAIMER_SHORT);
  if (at < 0) {
    const note = /not medical advice\.?/i.exec(body);
    if (note) at = body.lastIndexOf("\n\n", note.index) + 1; // start of that paragraph (0 if first)
  }
  if (at < 0) return body ? `${body}\n\n${line}` : line;
  const before = body.slice(0, at).trim();
  return [before, line, body.slice(at).trim()].filter(Boolean).join("\n\n");
}
