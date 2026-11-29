import { supabase } from "@/lib/supabase";
import { getComparison, loadCompareProducts } from "@/lib/comparisons";
import { parseCompareScript } from "@/lib/compare-script";
import { createCompareCopy } from "@/lib/compare-copy";
import { mergeHashtags, normalizeHashtags, type CopyResult } from "@/lib/copy";
import { HttpError, handler, json, paramId } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 60;

const PLATFORMS = ["tiktok", "instagram", "youtube"] as const;

// Writes TikTok, Instagram and YouTube titles, descriptions and hashtags for the comparison.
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

  const result = await createCompareCopy({ products, script }, cmp.words ?? []);
  const { data: settings } = await db.from("settings").select("curated_hashtags").eq("id", 1).maybeSingle();
  const curated: string[] = settings?.curated_hashtags ?? [];
  result.tiktok.hashtags = mergeHashtags(result.tiktok.hashtags, curated);
  result.instagram.hashtags = mergeHashtags(result.instagram.hashtags, curated);
  result.youtube.hashtags = mergeHashtags(result.youtube.hashtags, curated, 20);

  const { error } = await db.from("comparisons").update({ social_copy: result, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(`Saving the copy failed: ${error.message}`);
  await db.from("jobs").insert({ comparison_id: id, step: "copy", status: "done" });
  return json(result);
});

// Saves your edits to one platform.
export const PATCH = handler(async (req, ctx) => {
  const id = await paramId(ctx);
  const body = (await req.json().catch(() => ({}))) as { platform?: string; title?: unknown; description?: unknown; hashtags?: unknown };
  const platform = PLATFORMS.find((p) => p === body.platform);
  if (!platform) throw new HttpError("Unknown platform.");
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (!title) throw new HttpError("The title can't be empty.");
  if (title.length > 150) throw new HttpError("Title is too long (max 150 characters).");
  if (description.length > 5000) throw new HttpError("Description is too long (max 5000 characters).");
  const hashtags = normalizeHashtags(body.hashtags).slice(0, 30);

  const db = supabase();
  const cmp = await getComparison(db, id);
  if (!cmp?.social_copy) throw new HttpError("Generate the social copy first.", 404);
  const next: CopyResult = { ...cmp.social_copy, [platform]: { title, description, hashtags } };
  const { error } = await db.from("comparisons").update({ social_copy: next, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(`Saving failed: ${error.message}`);
  return json(next[platform]);
});
