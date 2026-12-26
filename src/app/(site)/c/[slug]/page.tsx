import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ScanCard from "@/components/site/ScanCard";
import SortToggle from "@/components/site/SortToggle";
import { supabase } from "@/lib/supabase";
import { categoryCounts, categoryScans, orEmptyIfUnconfigured, type ScanCard as Card } from "@/lib/library";
import { findCategory, slugsFor } from "@/lib/categories";

// Cached for a day; every change to a public scan refreshes it right away (src/lib/refresh-public.ts).
export const revalidate = 86400;

export function generateStaticParams() {
  return [];
}

// No searchParams here: this page is cached (revalidate), and reading the query string would make it fail at runtime.
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const ref = findCategory((await params).slug);
  if (!ref) return { title: "Not found", robots: { index: false } };
  const name = ref.sub?.name ?? ref.aisle.name;
  return {
    title: `${name}: ingredient breakdowns`,
    description: `${name} labels scanned and scored ingredient by ingredient. Compare what's in each product, in plain English.`,
    alternates: { canonical: `/c/${ref.sub?.slug ?? ref.aisle.slug}` },
  };
}

export default async function CategoryPage({ params }: Props) {
  const slug = (await params).slug;
  const ref = findCategory(slug);
  if (!ref) return notFound();
  const [scans, counts] = await Promise.all([
    orEmptyIfUnconfigured(() => categoryScans(supabase(), slugsFor(ref), "new"), []),
    orEmptyIfUnconfigured(() => categoryCounts(supabase()), new Map<string, number>()),
  ]);
  const name = ref.sub?.name ?? ref.aisle.name;
  const byScore = [...scans].sort((a, b) => b.score - a.score || b.createdAt.localeCompare(a.createdAt));
  const grid = (list: Card[]) => (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
      {list.map((s) => (
        <ScanCard key={s.id} scan={s} />
      ))}
    </div>
  );
  const siblings = ref.aisle.subs.filter((s) => (counts.get(s.slug) ?? 0) > 0);
  const pill = (active: boolean) =>
    `flex min-h-10 items-center rounded-full border-[1.5px] px-3.5 text-[14px] font-medium ${
      active ? "border-[#14201A] bg-[#14201A] text-white" : "border-[#C9D3CB] bg-[#EEF1EA] text-[#14201A] hover:border-[#14201A] hover:bg-white"
    }`;

  return (
    <div className="mx-auto max-w-6xl px-5 pb-24 pt-8 sm:px-8">
      <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-1.5 text-[15px] font-semibold text-[#1E6B45]">
        <Link href="/c">All categories</Link>
        {ref.sub && (
          <>
            <span aria-hidden className="text-[#8A968E]">›</span>
            <Link href={`/c/${ref.aisle.slug}`}>{ref.aisle.name}</Link>
          </>
        )}
      </nav>

      <div className="space-y-3 pb-8">
        <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">{name}</h1>
        <p className="max-w-2xl text-lg text-[#3C4A42]">
          {ref.sub ? `${name} labels scanned and scored ingredient by ingredient.` : ref.aisle.blurb}
        </p>
      </div>

      {siblings.length > 1 && (
        <div className="mb-6 flex flex-wrap gap-2">
          <Link href={`/c/${ref.aisle.slug}`} className={pill(!ref.sub)}>
            All {ref.aisle.name.toLowerCase()}
          </Link>
          {siblings.map((s) => (
            <Link key={s.slug} href={`/c/${s.slug}`} className={pill(ref.sub?.slug === s.slug)}>
              {s.name} <span className="ml-1.5 opacity-70">{counts.get(s.slug)}</span>
            </Link>
          ))}
        </div>
      )}

      {scans.length > 0 ? (
        <SortToggle count={scans.length} newest={grid(scans)} byScore={grid(byScore)} />
      ) : (
        <div className="space-y-2 rounded-[20px] border-[1.5px] border-dashed border-[#C99A00] bg-[#FFF8E1] p-8">
          <p className="font-display text-2xl font-bold">Nothing scanned here yet.</p>
          <p className="text-base text-[#3C4A42]">
            <Link className="underline" href="/c">
              Browse other categories
            </Link>{" "}
            or{" "}
            <Link className="underline" href="/search">
              search the library
            </Link>
            .
          </p>
        </div>
      )}

      <p className="mt-10 text-xs text-[#56635B]">
        Sorted by Fooddie Scanner’s score, our opinion under a general nutrition rubric, for information only. It isn’t a ranking of the
        best or worst products, a safety rating or a recommendation to buy or avoid anything.
      </p>
    </div>
  );
}
