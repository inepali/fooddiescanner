import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { HttpError, handler, json, paramId } from "@/lib/http";
import { deleteScan } from "@/lib/delete-scan";
import { findCategory, isSubSlug } from "@/lib/categories";
import { categorizeScan } from "@/lib/categorize";

export const runtime = "nodejs";

/** Refreshes the scan's public page and its directory pages. */
function refresh(id: string, ...categories: (string | null | undefined)[]) {
  revalidatePath(`/p/${id}`);
  revalidatePath("/c");
  for (const slug of categories) {
    const c = findCategory(slug);
    if (!c) continue;
    revalidatePath(`/c/${c.aisle.slug}`);
    if (c.sub) revalidatePath(`/c/${c.sub.slug}`);
  }
}

// Sets (or clears) the product name or the category, or turns the public report page on or off.
// { category: "auto" } asks the AI to pick one again.
export const PATCH = handler(async (req, ctx) => {
  const id = await paramId(ctx);
  const body = (await req.json().catch(() => ({}))) as { product_name?: unknown; is_public?: unknown; category?: unknown };

  if (body.category !== undefined) {
    const db = supabase();
    const { data: before } = await db.from("scans").select("category").eq("id", id).maybeSingle();
    if (!before) throw new HttpError("Scan not found.", 404);
    let category: string | null;
    if (body.category === "auto") {
      category = await categorizeScan(db, id, { force: true });
    } else {
      if (body.category !== null && !isSubSlug(body.category)) throw new HttpError("Pick a category from the list.");
      category = body.category as string | null;
      const { error } = await db.from("scans").update({ category }).eq("id", id);
      if (error) throw new Error(error.message);
    }
    refresh(id, before.category as string | null, category);
    return json({ category });
  }

  if (typeof body.is_public === "boolean") {
    const { data, error } = await supabase().from("scans").update({ is_public: body.is_public }).eq("id", id).select("is_public").maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new HttpError("Scan not found.", 404);
    const { data: row } = await supabase().from("scans").select("category").eq("id", id).maybeSingle();
    refresh(id, row?.category as string | null);
    return json({ is_public: data.is_public });
  }

  if (typeof body.product_name !== "string") throw new HttpError("product_name must be text.");
  const name = body.product_name.replace(/\s+/g, " ").trim();
  if (name.length > 120) throw new HttpError("Keep the name under 120 characters.");

  const { data, error } = await supabase()
    .from("scans")
    .update({ product_name: name || null })
    .eq("id", id)
    .select("product_name")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new HttpError("Scan not found.", 404);
  revalidatePath(`/p/${id}`);
  return json({ product_name: data.product_name });
});

// Deletes the scan, all its data and its stored photos, clips, voiceovers and videos.
export const DELETE = handler(async (_req, ctx) => {
  const id = await paramId(ctx);
  const result = await deleteScan(supabase(), id);
  revalidatePath(`/p/${id}`);
  return json({ ok: true, ...result });
});
