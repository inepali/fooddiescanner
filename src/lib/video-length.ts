// Length targets for single-product videos. Pure, so the browser, the server and the render worker can share them.

/** About 2.5 spoken words per second. */
export const WORDS_PER_SECOND = 2.5;
/** The length single-product videos aim for, as written in prompts and hints. Past one minute for TikTok Creator Rewards. */
export const VIDEO_RANGE = "65-75";
/** Real voice takes run at about 2.7 words per second, so 170-205 words is about 63-76 s. */
export const MIN_WORDS = 170;
export const MAX_WORDS = 205;
/** The length a script aims for (about 68 s spoken). */
export const TARGET_WORDS = 185;
/** TikTok Creator Rewards only pays on videos longer than this. */
export const MONETIZE_SECONDS = 60;
/** The editor flags a script longer than this many spoken seconds. */
export const MAX_SPOKEN_SECONDS = 85;
/**
 * Single-product renders refuse a voiceover longer than this (set MAX_VIDEO_SECONDS to change it).
 * Comparison videos are not affected.
 */
export const DEFAULT_MAX_VIDEO_SECONDS = 90;

export function maxVideoSeconds(env: string | undefined = typeof process !== "undefined" ? process.env.MAX_VIDEO_SECONDS : undefined): number {
  const n = Number(env);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX_VIDEO_SECONDS;
}

/** Spoken seconds for a word count. */
export function spokenSeconds(words: number): number {
  return Math.round(words / WORDS_PER_SECOND);
}
