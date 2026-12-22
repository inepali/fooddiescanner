import { readdir } from "node:fs/promises";
import { join } from "node:path";

// Small render choices kept apart from render-job.ts (which needs the database), so they can be unit tested.

/** How far uploaded footage may run past the narration before it is cut (keeps short videos short). */
export const FOOTAGE_OVERRUN_SECONDS = 1.5;

/**
 * Background music for the render: MUSIC_BED_FILE if set, else one of the files in assets/music
 * (picked by scan, so re-renders keep the same track), else none. Only use tracks you have the
 * rights to (royalty-free or licensed for social video).
 */
export async function pickMusic(scanId: string, dir = process.env.MUSIC_DIR ?? join(process.cwd(), "assets", "music")): Promise<string | null> {
  if (process.env.MUSIC_BED === "off") return null;
  if (process.env.MUSIC_BED_FILE) return process.env.MUSIC_BED_FILE;
  let files: string[] = [];
  try {
    files = (await readdir(dir)).filter((f) => /\.(mp3|m4a|aac|wav|ogg)$/i.test(f)).sort();
  } catch {
    return null;
  }
  if (files.length === 0) return null;
  let h = 0;
  for (const ch of scanId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return join(dir, files[h % files.length]);
}

/** The first-frame hook text: the script's, else the product name (6 words at most). */
export function hookText(onScreenHook: string | undefined, productName: string | null | undefined): string {
  const text = (onScreenHook ?? "").trim() || (productName ?? "").trim();
  return text.split(/\s+/).filter(Boolean).slice(0, 6).join(" ");
}

/**
 * A keyword file name for the final video, such as "belvita-blueberry-ingredients": TikTok and
 * YouTube may read the uploaded file's name. Built from the script's search phrase, else the product name.
 */
export function videoFileSlug(searchPhrase: string | null | undefined, productName: string | null | undefined): string {
  const words = (s: string | null | undefined) => (s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  let parts = words(searchPhrase);
  if (parts.length === 0) {
    parts = words(productName).slice(0, 6);
    if (parts.length) parts.push("ingredients");
  }
  let slug = "";
  for (const p of parts) if ((slug ? slug.length + 1 : 0) + p.length <= 60) slug = slug ? `${slug}-${p}` : p; else break;
  return slug || "ingredient-check";
}
