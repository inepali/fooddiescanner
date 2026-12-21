import { randomUUID } from "node:crypto";
import { supabase } from "@/lib/supabase";
import { HttpError, handler, json, paramId } from "@/lib/http";
import { getComparison, getThumbnail } from "@/lib/comparisons";
import { deleteMedia, putMedia } from "@/lib/storage";
import { THUMB_MAX_BYTES, parseDesign, type ThumbDesign } from "@/lib/thumbnail";

export const runtime = "nodejs";

/**
 * Saves the YouTube thumbnail: multipart { file: JPEG, design?: JSON }. The browser draws it at 1280x720
 * (or crops the picture you uploaded). Without a design it is your own picture.
 */
export const POST = handler(async (req, ctx) => {
  const id = await paramId(ctx);
  const db = supabase();
  const cmp = await getComparison(db, id);
  if (!cmp) throw new HttpError("Comparison not found.", 404);
  const { thumbnail: old, ready } = await getThumbnail(db, id);
  if (!ready) throw new HttpError("Run migration 0030_comparison_thumbnail.sql in Supabase first.", 500);

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new HttpError("The thumbnail picture is missing.");
  if (file.size > THUMB_MAX_BYTES) throw new HttpError("The thumbnail is too large (max 2 MB).", 413);
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new HttpError("The thumbnail must be a JPEG.");

  let design: ThumbDesign | null = null;
  const raw = form.get("design");
  if (typeof raw === "string" && raw) {
    try {
      design = parseDesign(JSON.parse(raw), cmp.scan_ids.length);
    } catch {
      throw new HttpError("The thumbnail design isn't valid.");
    }
  }

  const key = `comparisons/${id}/thumbnail-${randomUUID()}.jpg`;
  await putMedia("images", key, bytes, "image/jpeg");
  const { error } = await db.from("comparisons").update({ thumbnail_path: key, thumbnail_design: design }).eq("id", id);
  if (error) {
    await deleteMedia("images", key).catch(() => {});
    throw new Error(`Saving the thumbnail failed: ${error.message}`);
  }
  if (old) await deleteMedia("images", old.path).catch(() => {});
  return json({ ok: true });
});
