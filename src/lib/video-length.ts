// Length targets for single-product videos. Pure, so the browser, the server and the render worker can share them.

/** About 2.5 spoken words per second. */
export const WORDS_PER_SECOND = 2.5;
/** 25-40 seconds of narration is roughly 60-100 words. */
export const MIN_WORDS = 60;
export const MAX_WORDS = 100;
/** The length a script aims for (about 32 s). */
export const TARGET_WORDS = 80;
/** The editor flags a script longer than this many spoken seconds. */
export const MAX_SPOKEN_SECONDS = 40;
/**
 * Single-product renders refuse a voiceover longer than this (set MAX_VIDEO_SECONDS to change it).
 * Comparison videos are not affected.
 */
export const DEFAULT_MAX_VIDEO_SECONDS = 45;

export function maxVideoSeconds(env: string | undefined = typeof process !== "undefined" ? process.env.MAX_VIDEO_SECONDS : undefined): number {
  const n = Number(env);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX_VIDEO_SECONDS;
}

/** Spoken seconds for a word count. */
export function spokenSeconds(words: number): number {
  return Math.round(words / WORDS_PER_SECOND);
}
