import type { Metadata } from "next";
import AisleGrid from "@/components/site/AisleGrid";
import SearchBar from "@/components/site/SearchBar";
import { supabase } from "@/lib/supabase";
import { categoryCounts, orEmptyIfUnconfigured } from "@/lib/library";

// Cached for a day; every change to a public scan refreshes it right away (src/lib/refresh-public.ts).
export const revalidate = 86400;

export const metadata: Metadata = {
  title: "Browse food labels by category",
  description: "Every scanned food label, grouped by grocery aisle: cereal, chips, yogurt, drinks and more. Ingredient-by-ingredient breakdowns, free to read.",
  alternates: { canonical: "/c" },
};

export default async function CategoriesPage() {
  const counts = await orEmptyIfUnconfigured(() => categoryCounts(supabase()), new Map<string, number>());
  return (
    <div className="mx-auto max-w-6xl px-5 pb-24 pt-8 sm:px-8">
      <div className="flex flex-col items-center gap-6 pb-12 text-center">
        <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">Browse by category</h1>
        <p className="max-w-2xl text-lg text-[#3C4A42]">Every label in the library, grouped the way you shop. Pick an aisle or jump straight to a category.</p>
        <SearchBar />
      </div>
      <AisleGrid counts={counts} />
    </div>
  );
}
