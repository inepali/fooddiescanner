import { readJson } from "./image";
import { drawThumbnail, loadThumbFont, toJpeg } from "./thumbnail-draw";
import { TALL_H, TALL_W, THUMB_H, THUMB_W, parseDesign, type ThumbDesign, type ThumbIdea } from "./thumbnail";

// `base` is the owner's API address: /api/comparisons/<id> (wide) or /api/scans/<id> (tall, for Shorts).
// Browser only: the steps shared by the thumbnail editor and "Generate social copy", which makes one by itself.

export type ThumbItem = { name: string; score: number | null };
/** Photos per product, in the comparison's order; the first one is the default. */
export type ThumbPhotos = { id: string; label: string }[][];

/** The saved design, or a starting one. A photo that is gone (or was never chosen) becomes the product's first. */
export function startDesign(saved: unknown, photos: ThumbPhotos, ranking: number[], tall: boolean): ThumbDesign {
  const d = parseDesign(saved ?? { spotlight: ranking[ranking.length - 1], highlight: tall ? "REALLY" : "WINS" }, photos.length, tall);
  return { ...d, photos: d.photos.map((p, i) => (photos[i].some((x) => x.id === p.mediaId) ? p : { mediaId: photos[i][0]?.id ?? null, zoom: 1, x: 0.5, y: 0.5 })) };
}

export const photoUrl = (base: string, mediaId: string) => `${base}/thumbnail/photo?media=${mediaId}`;

export async function fetchIdeas(base: string): Promise<ThumbIdea[]> {
  return (await readJson<{ ideas: ThumbIdea[]; error?: string }>(await fetch(`${base}/thumbnail/ideas`, { method: "POST" }))).ideas;
}

/** Saves the picture; no design means it is your own upload. */
export async function saveThumbnail(base: string, file: Blob, design: ThumbDesign | null): Promise<void> {
  const form = new FormData();
  form.append("file", file, "thumbnail.jpg");
  if (design) form.append("design", JSON.stringify(design));
  await readJson(await fetch(`${base}/thumbnail`, { method: "POST", body: form }));
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("A product photo couldn't be loaded."));
    img.src = src;
  });
}

/** Makes and saves a thumbnail from the AI's first idea. Returns a remark when something was off, else null. */
export async function makeThumbnail(base: string, items: ThumbItem[], photos: ThumbPhotos, ranking: number[], tall = false): Promise<string | null> {
  const missing = items.filter((_, i) => !photos[i].length).map((it) => it.name);
  if (missing.length) return `No thumbnail made: add a photo of ${missing.join(", ")} first.`;
  let design = startDesign(null, photos, ranking, tall);
  let remark: string | null = null;
  try {
    design = { ...design, ...(await fetchIdeas(base))[0] };
  } catch {
    remark = "The AI thumbnail ideas didn't load, so the thumbnail has a standard headline. You can change it in the YouTube card.";
  }
  const [images] = await Promise.all([Promise.all(design.photos.map((p) => loadImage(photoUrl(base, p.mediaId!)))), loadThumbFont()]);
  const canvas = document.createElement("canvas");
  canvas.width = tall ? TALL_W : THUMB_W;
  canvas.height = tall ? TALL_H : THUMB_H;
  drawThumbnail(canvas.getContext("2d")!, design, items.map((it, i) => ({ name: it.name, score: it.score, image: images[i] })));
  await saveThumbnail(base, await toJpeg(canvas), design);
  return remark;
}
