import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "./http";
import { deleteMedia, getMedia, putMedia } from "./storage";
import { THUMB_MAX_BYTES, parseDesign, type ThumbDesign } from "./thumbnail";

// Saving and reading thumbnails, shared by comparisons and scans.

export type ThumbOwner = "comparisons" | "scans";
export type SavedThumbnail = { path: string; design: unknown };
const MIGRATION: Record<ThumbOwner, string> = { comparisons: "0030_comparison_thumbnail.sql", scans: "0031_scan_thumbnail.sql" };

/** The saved YouTube thumbnail. Read on its own, so the pages keep working before the migration has been run. */
export async function getThumbnail(db: SupabaseClient, owner: ThumbOwner, id: string): Promise<{ thumbnail: SavedThumbnail | null; ready: boolean }> {
  const { data, error } = await db.from(owner).select("thumbnail_path, thumbnail_design").eq("id", id).maybeSingle();
  if (error) return { thumbnail: null, ready: false };
  return { thumbnail: data?.thumbnail_path ? { path: data.thumbnail_path as string, design: data.thumbnail_design ?? null } : null, ready: true };
}

/** Saves multipart { file: JPEG, design?: JSON } drawn (or cropped) by the browser. Without a design it is your own picture. */
export async function saveThumbnailForm(db: SupabaseClient, owner: ThumbOwner, id: string, productCount: number, form: FormData): Promise<void> {
  const { thumbnail: old, ready } = await getThumbnail(db, owner, id);
  if (!ready) throw new HttpError(`Run migration ${MIGRATION[owner]} in Supabase first.`, 500);

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new HttpError("The thumbnail picture is missing.");
  if (file.size > THUMB_MAX_BYTES) throw new HttpError("The thumbnail is too large (max 2 MB).", 413);
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new HttpError("The thumbnail must be a JPEG.");

  let design: ThumbDesign | null = null;
  const raw = form.get("design");
  if (typeof raw === "string" && raw) {
    try {
      design = parseDesign(JSON.parse(raw), productCount, owner === "scans");
    } catch {
      throw new HttpError("The thumbnail design isn't valid.");
    }
  }

  const key = `${owner}/${id}/thumbnail-${randomUUID()}.jpg`;
  await putMedia("images", key, bytes, "image/jpeg");
  const { error } = await db.from(owner).update({ thumbnail_path: key, thumbnail_design: design }).eq("id", id);
  if (error) {
    await deleteMedia("images", key).catch(() => {});
    throw new Error(`Saving the thumbnail failed: ${error.message}`);
  }
  if (old) await deleteMedia("images", old.path).catch(() => {});
}

const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ?media=<id>: a photo of one of these scans, from our own address. A canvas that draws a picture from
 * another site (the signed R2 links) can't be exported. Admin only, unlike /img/<id>.
 */
export async function photoResponse(db: SupabaseClient, req: Request, scanIds: string[]): Promise<Response> {
  const mediaId = new URL(req.url).searchParams.get("media") ?? "";
  if (!UUID.test(mediaId)) throw new HttpError("Not found.", 404);
  const { data: media } = await db
    .from("scan_media")
    .select("storage_path")
    .eq("id", mediaId)
    .in("scan_id", scanIds)
    .in("kind", ["product_image", "label"])
    .maybeSingle();
  if (!media) throw new HttpError("Not found.", 404);
  const path = media.storage_path as string;
  const bytes = await getMedia("images", path);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": TYPES[path.split(".").pop()?.toLowerCase() ?? ""] ?? "image/jpeg",
      "Cache-Control": "private, max-age=604800, immutable",
    },
  });
}

type PhotoRow = { id: string; scan_id: string; kind: string; sort_order: number };
/** Photos to choose from in the thumbnail maker, per scan: product photos first, then the label. */
export function thumbPhotos(rows: PhotoRow[], scanIds: string[]): { id: string; label: string }[][] {
  return scanIds.map((sid) => {
    const of = (kind: string) => rows.filter((m) => m.scan_id === sid && m.kind === kind).sort((a, b) => a.sort_order - b.sort_order);
    return [
      ...of("product_image").map((m, i) => ({ id: m.id, label: `Product photo ${i + 1}` })),
      ...of("label").map((m, i) => ({ id: m.id, label: i ? `Label photo ${i + 1}` : "Label photo" })),
    ];
  });
}
