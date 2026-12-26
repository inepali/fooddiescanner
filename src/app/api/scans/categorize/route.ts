import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { handler, json } from "@/lib/http";
import { categorizeUntagged } from "@/lib/categorize";

export const runtime = "nodejs";
export const maxDuration = 60;

// Tags a batch of analyzed scans that have no category yet (the History page calls it until none are left).
export const POST = handler(async () => {
  const result = await categorizeUntagged(supabase(), 10);
  if (result.tagged > 0) {
    revalidatePath("/");
    revalidatePath("/c");
    // Every category page. The (site) route group has to be in the path for a [slug] pattern to match.
    revalidatePath("/(site)/c/[slug]", "page");
  }
  return json(result);
});
