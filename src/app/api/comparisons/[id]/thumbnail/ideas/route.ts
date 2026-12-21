import { supabase } from "@/lib/supabase";
import { HttpError, handler, json, paramId } from "@/lib/http";
import { getComparison, loadCompareProducts } from "@/lib/comparisons";
import { parseCompareScript } from "@/lib/compare-script";
import { createThumbnailIdeas } from "@/lib/thumbnail-ideas";

export const runtime = "nodejs";
export const maxDuration = 60;

// Three thumbnail ideas (headline, layout, colours) from the script. Text only: the photos stay your own.
export const POST = handler(async (_req, ctx) => {
  const id = await paramId(ctx);
  const db = supabase();
  const cmp = await getComparison(db, id);
  if (!cmp?.script) throw new HttpError("Create the script first.");
  const script = parseCompareScript(cmp.script, cmp.scan_ids.length);
  let products;
  try {
    products = await loadCompareProducts(db, cmp.scan_ids);
  } catch (e) {
    throw new HttpError(e instanceof Error ? e.message : "A product is missing.");
  }
  return json({ ideas: await createThumbnailIdeas({ products, script }) });
});
