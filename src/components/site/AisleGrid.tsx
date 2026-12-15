import Link from "next/link";
import { AISLES } from "@/lib/categories";

/** Directory aisles that have public scans, each with its subcategories and counts. */
export default function AisleGrid({ counts, compact = false }: { counts: Map<string, number>; compact?: boolean }) {
  const aisles = AISLES.map((a) => {
    const subs = a.subs.map((s) => ({ ...s, count: counts.get(s.slug) ?? 0 })).filter((s) => s.count > 0);
    return { ...a, subs, total: subs.reduce((n, s) => n + s.count, 0) };
  }).filter((a) => a.total > 0);

  if (aisles.length === 0) {
    return <p className="rounded-2xl bg-[#F6F7F2] p-8 text-[#3C4A42]">Categories are being filled in. Check back soon.</p>;
  }
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {aisles.map((a) => (
        <div key={a.slug} className="flex flex-col gap-3 rounded-[20px] border border-[#E2E6DE] bg-white p-6">
          <Link href={`/c/${a.slug}`} className="group flex items-baseline justify-between gap-3">
            <h3 className="font-display text-2xl font-bold group-hover:underline">{a.name}</h3>
            <span className="shrink-0 text-sm font-semibold text-[#56635B]">
              {a.total} {a.total === 1 ? "product" : "products"}
            </span>
          </Link>
          {!compact && <p className="text-[15px] text-[#3C4A42]">{a.blurb}</p>}
          <div className="flex flex-wrap gap-2">
            {a.subs.map((s) => (
              <Link
                key={s.slug}
                href={`/c/${s.slug}`}
                className="flex min-h-10 items-center rounded-full border-[1.5px] border-[#C9D3CB] bg-[#EEF1EA] px-3.5 text-[14px] font-medium text-[#14201A] hover:border-[#14201A] hover:bg-white"
              >
                {s.name} <span className="ml-1.5 text-[#56635B]">{s.count}</span>
              </Link>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
