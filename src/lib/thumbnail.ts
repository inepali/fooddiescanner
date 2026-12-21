// YouTube thumbnail of a comparison (1280x720) or of a scan's Short (1080x1920, "tall"): the design (what is saved and edited) and the headline fitting.
// Used by the browser and the server. Drawing is in thumbnail-draw.ts, the AI ideas in thumbnail-ideas.ts.

export const THUMB_W = 1280;
export const THUMB_H = 720;
/** Shorts thumbnails are vertical. */
export const TALL_W = 1080;
export const TALL_H = 1920;
/** YouTube takes up to 50 MB, but a 1280x720 JPEG is far below this. */
export const THUMB_MAX_BYTES = 2 * 1024 * 1024;

export const THUMB_LAYOUTS = { versus: "Versus", lineup: "Line-up", spotlight: "Spotlight" } as const;
export const TALL_LAYOUTS = { photo: "Full photo", card: "Card", score: "Big score" } as const;
export type TallLayout = keyof typeof TALL_LAYOUTS;
export type ThumbLayout = keyof typeof THUMB_LAYOUTS | TallLayout;
export const layoutsFor = (tall: boolean): Partial<Record<ThumbLayout, string>> => (tall ? TALL_LAYOUTS : THUMB_LAYOUTS);
export const isTall = (l: ThumbLayout): l is TallLayout => Object.hasOwn(TALL_LAYOUTS, l);

export const THUMB_PALETTES = {
  punch: { label: "Yellow", bg: ["#ffd60a", "#ff9f0a"], text: "#111111", mark: "#d70015", markText: "#ffffff" },
  alert: { label: "Red", bg: ["#ff3b30", "#a30012"], text: "#ffffff", mark: "#ffd60a", markText: "#111111" },
  fresh: { label: "Green", bg: ["#22c55e", "#087a3b"], text: "#ffffff", mark: "#ffe600", markText: "#111111" },
  night: { label: "Dark", bg: ["#2b2f3a", "#08090c"], text: "#ffffff", mark: "#ffd60a", markText: "#111111" },
} as const;
export type ThumbPalette = keyof typeof THUMB_PALETTES;

export const THUMB_SCORES = { mystery: "“?” (keeps the secret)", shown: "Real scores", hidden: "No scores" } as const;
export type ThumbScores = keyof typeof THUMB_SCORES;

export const HEADLINE_MAX = 40;

/** Where a photo sits in its frame: zoom 1 to 3, x/y 0 to 1 (0.5 is centred). */
export type ThumbPhoto = { mediaId: string | null; zoom: number; x: number; y: number };
export type ThumbDesign = {
  layout: ThumbLayout;
  palette: ThumbPalette;
  scores: ThumbScores;
  headline: string;
  /** One word of the headline drawn on a coloured block, or "". */
  highlight: string;
  /** 1-based product shown big in the Spotlight layout. */
  spotlight: number;
  /** One per product, in the comparison's order. */
  photos: ThumbPhoto[];
};
export type ThumbIdea = Pick<ThumbDesign, "layout" | "palette" | "headline" | "highlight" | "spotlight">;

const isKey = <T extends object>(o: T, v: unknown): v is keyof T => typeof v === "string" && Object.hasOwn(o, v);
const clamp = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === "number" ? v : Number.NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Compares words without case or punctuation, so "sugar" marks "SUGAR?". */
export const wordKey = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** A design from the database or the browser, with every field made safe. */
export function parseDesign(raw: unknown, productCount: number, tall = false): ThumbDesign {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const photos = Array.isArray(o.photos) ? o.photos : [];
  return {
    layout: tall ? (isKey(TALL_LAYOUTS, o.layout) ? o.layout : "card") : isKey(THUMB_LAYOUTS, o.layout) ? o.layout : "versus",
    palette: isKey(THUMB_PALETTES, o.palette) ? o.palette : "punch",
    scores: isKey(THUMB_SCORES, o.scores) ? o.scores : tall ? "shown" : "mystery",
    headline: typeof o.headline === "string" ? o.headline.replace(/\s+/g, " ").slice(0, HEADLINE_MAX) : tall ? "WHAT'S REALLY IN IT?" : "WHICH ONE WINS?",
    highlight: typeof o.highlight === "string" ? o.highlight.trim().slice(0, HEADLINE_MAX) : "",
    spotlight: Math.round(clamp(o.spotlight, 1, productCount, 1)),
    photos: Array.from({ length: productCount }, (_, i) => {
      const p = (typeof photos[i] === "object" && photos[i] !== null ? photos[i] : {}) as Record<string, unknown>;
      return {
        mediaId: typeof p.mediaId === "string" && UUID.test(p.mediaId) ? p.mediaId : null,
        zoom: clamp(p.zoom, 1, 3, 1),
        x: clamp(p.x, 0, 1, 0.5),
        y: clamp(p.y, 0, 1, 0.5),
      };
    }),
  };
}

/**
 * The biggest font size (and line breaks) at which the text fits the box.
 * `measure` returns the width of a string at 100px; `lineHeight` is a multiple of the size.
 */
export function fitHeadline(
  text: string,
  measure: (s: string) => number,
  box: { width: number; height: number; maxLines: number; maxSize: number; lineHeight: number },
): { size: number; lines: string[] } {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { size: 0, lines: [] };
  let best = { size: 0, lines: [words.join(" ")] };
  // Headlines are a handful of words, so trying every split is cheap.
  const split = (from: number, left: number, lines: string[]) => {
    if (from === words.length) {
      const widest = Math.max(...lines.map(measure));
      const size = Math.floor(Math.min(box.maxSize, (box.width / widest) * 100, box.height / (lines.length * box.lineHeight)));
      if (size > best.size) best = { size, lines };
      return;
    }
    if (left === 0) return;
    for (let to = left === 1 ? words.length : from + 1; to <= words.length; to++) split(to, left - 1, [...lines, words.slice(from, to).join(" ")]);
  };
  split(0, Math.min(box.maxLines, words.length), []);
  return best;
}
