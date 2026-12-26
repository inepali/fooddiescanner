import { revalidatePath } from "next/cache";
import { publicPaths } from "./public-paths";

/**
 * Rebuilds the public pages that show a scan on their next visit. The home and category pages are cached
 * for a day, so call this after anything that changes what they show: public on/off, name, photo,
 * category, review, analysis or delete.
 */
export function refreshPublicPages(id: string, ...categories: (string | null | undefined)[]) {
  for (const path of publicPaths(id, ...categories)) revalidatePath(path);
}
