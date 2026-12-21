import { supabase } from "@/lib/supabase";
import { HttpError, handler, json, paramId } from "@/lib/http";
import { getComparison } from "@/lib/comparisons";
import { saveThumbnailForm } from "@/lib/thumbnail-server";

export const runtime = "nodejs";

/** Saves the comparison's YouTube thumbnail (1280x720). */
export const POST = handler(async (req, ctx) => {
  const id = await paramId(ctx);
  const db = supabase();
  const cmp = await getComparison(db, id);
  if (!cmp) throw new HttpError("Comparison not found.", 404);
  await saveThumbnailForm(db, "comparisons", id, cmp.scan_ids.length, await req.formData());
  return json({ ok: true });
});
