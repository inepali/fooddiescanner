// AI category tagging for scans (see categories.ts). Never blocks a scan: on any error the
// scan simply stays untagged, and the admin "Tag uncategorized scans" button can try again.
import type { SupabaseClient } from "@supabase/supabase-js";
import { generateText } from "./llm.ts";
import { categoryPrompt, parseCategoryAnswer } from "./categories.ts";

/** Asks the model for one subcategory slug for this product, or null if it can't tell. */
export async function suggestCategory(input: { productName: string | null; ingredients: string[]; brands?: string | null }): Promise<string | null> {
  if (!input.productName && input.ingredients.length === 0) return null;
  const name = [input.brands, input.productName].filter(Boolean).join(" ") || null;
  const text = await generateText(categoryPrompt({ productName: name, ingredients: input.ingredients }));
  return parseCategoryAnswer(text);
}

/** Tags one scan, unless it already has a category (yours is never overwritten). Returns the slug, or null. */
export async function categorizeScan(db: SupabaseClient, id: string, opts: { force?: boolean } = {}): Promise<string | null> {
  const { data: scan } = await db.from("scans").select("id, product_name, category, off_data").eq("id", id).maybeSingle();
  if (!scan) return null;
  if (scan.category && !opts.force) return scan.category as string;
  const { data: ings } = await db.from("scan_ingredients").select("raw_name").eq("scan_id", id).order("position").limit(12);
  // An answer that isn't on the list lands in "Other", so the backfill never loops on it; fix it by hand.
  const slug = (await suggestCategory({
    productName: scan.product_name as string | null,
    brands: (scan.off_data as { brands?: string | null } | null)?.brands ?? null,
    ingredients: ((ings ?? []) as { raw_name: string }[]).map((r) => r.raw_name),
  })) ?? "other";
  const { error } = await db.from("scans").update({ category: slug }).eq("id", id);
  if (error) throw new Error(error.message);
  return slug;
}

/** Tags up to `limit` analyzed scans that have no category yet. */
export async function categorizeUntagged(db: SupabaseClient, limit = 15): Promise<{ tagged: number; failed: number; remaining: number }> {
  const { data, error } = await db
    .from("scans")
    .select("id")
    .eq("status", "analyzed")
    .is("category", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  let tagged = 0;
  let failed = 0;
  for (const row of (data ?? []) as { id: string }[]) {
    try {
      if (await categorizeScan(db, row.id)) tagged++;
      else failed++;
    } catch {
      failed++;
    }
  }
  const { count } = await db.from("scans").select("id", { count: "exact", head: true }).eq("status", "analyzed").is("category", null);
  return { tagged, failed, remaining: count ?? 0 };
}
