import { supabase } from "@/lib/supabase";
import { HttpError, handler, json, paramId } from "@/lib/http";
import { latestVideo } from "@/lib/queries";
import { parseScript, type VideoScript } from "@/lib/script";
import { createScanIdeas } from "@/lib/thumbnail-ideas";

export const runtime = "nodejs";
export const maxDuration = 60;

// Three Shorts thumbnail ideas (headline, layout, colours) for a scan. Text only: the photo stays your own.
export const POST = handler(async (_req, ctx) => {
  const id = await paramId(ctx);
  const db = supabase();
  const [{ data: scan }, { data: ings }, video] = await Promise.all([
    db.from("scans").select("product_name, status, overall_score").eq("id", id).maybeSingle(),
    db.from("scan_ingredients").select("raw_name, score, reason").eq("scan_id", id).order("position"),
    latestVideo(db, id),
  ]);
  if (!scan) throw new HttpError("Scan not found.", 404);
  if (scan.status !== "analyzed" || scan.overall_score === null) throw new HttpError("Analyze the label first.");
  let script: VideoScript | null = null;
  try {
    script = video?.script ? parseScript(video.script) : null;
  } catch {
    // ideas work without the script
  }
  const ideas = await createScanIdeas({
    name: (scan.product_name as string | null) ?? "this product",
    overall: scan.overall_score as number,
    ingredients: (ings ?? []).map((x) => ({ name: x.raw_name as string, score: (x.score as number | null) ?? 50, reason: (x.reason as string | null) ?? null })),
    hook: script?.onScreenHook ?? script?.scenes[0]?.voiceover ?? null,
    title: script?.title ?? null,
  });
  return json({ ideas });
});
