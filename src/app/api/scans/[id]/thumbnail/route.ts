import { supabase } from "@/lib/supabase";
import { HttpError, handler, json, paramId } from "@/lib/http";
import { saveThumbnailForm } from "@/lib/thumbnail-server";

export const runtime = "nodejs";

/** Saves the scan's Shorts thumbnail (1080x1920). */
export const POST = handler(async (req, ctx) => {
  const id = await paramId(ctx);
  const db = supabase();
  const { data: scan } = await db.from("scans").select("id").eq("id", id).maybeSingle();
  if (!scan) throw new HttpError("Scan not found.", 404);
  await saveThumbnailForm(db, "scans", id, 1, await req.formData());
  return json({ ok: true });
});
