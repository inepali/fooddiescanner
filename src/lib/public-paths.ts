import { findCategory } from "./categories.ts";

/**
 * The cached public pages that show a scan: its report, the home page, the category directory, and every
 * page in its aisle (they list each other's counts). Pass the old category too when it changes.
 */
export function publicPaths(id: string, ...categories: (string | null | undefined)[]): string[] {
  const paths = new Set([`/p/${id}`, "/", "/c"]);
  for (const slug of categories) {
    const c = slug ? findCategory(slug) : null;
    if (!c) continue;
    paths.add(`/c/${c.aisle.slug}`);
    for (const s of c.aisle.subs) paths.add(`/c/${s.slug}`);
  }
  return [...paths];
}
