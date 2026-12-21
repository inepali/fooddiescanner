import { supabase } from "@/lib/supabase";
import { HttpError, handler, paramId } from "@/lib/http";
import { getComparison } from "@/lib/comparisons";
import { getMedia } from "@/lib/storage";

export const runtime = "nodejs";

const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET ?media=<id>: a photo of one of this comparison's products, from our own address. A canvas that draws
 * a picture from another site (the signed R2 links) can't be exported. Admin only, unlike /img/<id>.
 */
export const GET = handler(async (req, ctx) => {
  const id = await paramId(ctx);
  const mediaId = new URL(req.url).searchParams.get("media") ?? "";
  if (!UUID.test(mediaId)) throw new HttpError("Not found.", 404);
  const db = supabase();
  const cmp = await getComparison(db, id);
  if (!cmp) throw new HttpError("Not found.", 404);
  const { data: media } = await db
    .from("scan_media")
    .select("storage_path")
    .eq("id", mediaId)
    .in("scan_id", cmp.scan_ids)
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
});
