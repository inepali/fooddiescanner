import type { MetadataRoute } from "next";
import { supabase } from "@/lib/supabase";
import { categoryCounts, orEmpty, publicScanIds } from "@/lib/library";
import { AISLES } from "@/lib/categories";

export const revalidate = 3600;

const SITE = process.env.SITE_URL ?? "https://www.fooddiescanner.com";

/** The public library: home, search, the category directory, and every public scan's report. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [scans, counts] = await Promise.all([
    orEmpty(() => publicScanIds(supabase()), []),
    orEmpty(() => categoryCounts(supabase()), new Map<string, number>()),
  ]);
  // Only aisles and categories that have public scans (empty pages aren't worth crawling).
  const categories = AISLES.flatMap((a) => {
    const subs = a.subs.filter((s) => (counts.get(s.slug) ?? 0) > 0).map((s) => s.slug);
    return subs.length ? [a.slug, ...subs] : [];
  });
  return [
    { url: `${SITE}/`, changeFrequency: "daily", priority: 1 },
    { url: `${SITE}/search`, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE}/scoring-rubric`, changeFrequency: "monthly", priority: 0.7 },
    ...(categories.length ? [{ url: `${SITE}/c`, changeFrequency: "weekly" as const, priority: 0.8 }] : []),
    ...categories.map((slug) => ({ url: `${SITE}/c/${slug}`, changeFrequency: "weekly" as const, priority: 0.7 })),
    ...scans.map((s) => ({ url: `${SITE}/p/${s.id}`, lastModified: new Date(s.createdAt), changeFrequency: "monthly" as const, priority: 0.6 })),
  ];
}
