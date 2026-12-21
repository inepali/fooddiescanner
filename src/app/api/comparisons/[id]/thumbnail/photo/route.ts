import { supabase } from "@/lib/supabase";
import { HttpError, handler, paramId } from "@/lib/http";
import { getComparison } from "@/lib/comparisons";
import { photoResponse } from "@/lib/thumbnail-server";

export const runtime = "nodejs";

export const GET = handler(async (req, ctx) => {
  const id = await paramId(ctx);
  const db = supabase();
  const cmp = await getComparison(db, id);
  if (!cmp) throw new HttpError("Not found.", 404);
  return photoResponse(db, req, cmp.scan_ids);
});
