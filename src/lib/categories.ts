// Two-level product categories for the public directory (/c/<slug>): aisles, each with
// subcategories. A scan stores one subcategory slug in scans.category. Every slug (aisle or
// subcategory) is unique, so /c/snacks (an aisle) and /c/chips (a subcategory) never clash.
// Kept free of server code so the browser can import it.

export type Sub = { slug: string; name: string };
export type Aisle = { slug: string; name: string; blurb: string; subs: Sub[] };

export const AISLES: Aisle[] = [
  {
    slug: "breakfast",
    name: "Breakfast",
    blurb: "Cereal, oatmeal, granola and other morning staples.",
    subs: [
      { slug: "cereal", name: "Cereal" },
      { slug: "oatmeal-granola", name: "Oatmeal & granola" },
      { slug: "pancakes-waffles", name: "Pancakes & waffles" },
      { slug: "toaster-pastries", name: "Toaster pastries" },
    ],
  },
  {
    slug: "snacks",
    name: "Snacks",
    blurb: "Chips, crackers, cookies, bars and everything in between.",
    subs: [
      { slug: "chips", name: "Chips" },
      { slug: "crackers", name: "Crackers" },
      { slug: "cookies", name: "Cookies" },
      { slug: "candy-chocolate", name: "Candy & chocolate" },
      { slug: "snack-bars", name: "Protein & snack bars" },
      { slug: "nuts-trail-mix", name: "Nuts & trail mix" },
      { slug: "popcorn-pretzels", name: "Popcorn & pretzels" },
      { slug: "kids-snacks", name: "Kids' snacks & fruit snacks" },
    ],
  },
  {
    slug: "dairy",
    name: "Dairy & alternatives",
    blurb: "Milk, yogurt, cheese, butter and plant-based versions.",
    subs: [
      { slug: "milk", name: "Milk" },
      { slug: "plant-milk", name: "Plant-based milk" },
      { slug: "yogurt", name: "Yogurt" },
      { slug: "cheese", name: "Cheese" },
      { slug: "butter-spreads", name: "Butter & spreads" },
      { slug: "coffee-creamer", name: "Coffee creamer" },
    ],
  },
  {
    slug: "drinks",
    name: "Drinks",
    blurb: "Soda, juice, sports and energy drinks, shakes and more.",
    subs: [
      { slug: "soda", name: "Soda" },
      { slug: "juice", name: "Juice" },
      { slug: "sports-energy", name: "Sports & energy drinks" },
      { slug: "protein-shakes", name: "Protein shakes" },
      { slug: "coffee-tea", name: "Coffee & tea drinks" },
      { slug: "flavored-water", name: "Flavored water" },
    ],
  },
  {
    slug: "bakery",
    name: "Bread & bakery",
    blurb: "Bread, tortillas, buns and packaged baked goods.",
    subs: [
      { slug: "bread", name: "Bread" },
      { slug: "tortillas-wraps", name: "Tortillas & wraps" },
      { slug: "cakes-pastries", name: "Cakes, muffins & pastries" },
    ],
  },
  {
    slug: "pantry",
    name: "Pantry",
    blurb: "Sauces, spreads, soups, pasta and other shelf staples.",
    subs: [
      { slug: "pasta-sauce", name: "Pasta sauce" },
      { slug: "nut-butters", name: "Peanut & nut butters" },
      { slug: "jams-sweet-spreads", name: "Jams & sweet spreads" },
      { slug: "condiments", name: "Condiments & dressings" },
      { slug: "soups", name: "Soups & broth" },
      { slug: "pasta-rice", name: "Pasta, rice & grains" },
      { slug: "canned-foods", name: "Canned foods" },
      { slug: "baking", name: "Baking mixes & sweeteners" },
    ],
  },
  {
    slug: "frozen",
    name: "Frozen",
    blurb: "Frozen meals, pizza, breakfast and desserts.",
    subs: [
      { slug: "frozen-meals", name: "Frozen meals" },
      { slug: "frozen-pizza", name: "Frozen pizza" },
      { slug: "frozen-breakfast", name: "Frozen breakfast" },
      { slug: "frozen-snacks", name: "Frozen snacks & appetizers" },
      { slug: "ice-cream", name: "Ice cream & frozen desserts" },
    ],
  },
  {
    slug: "meat",
    name: "Meat & seafood",
    blurb: "Deli meat, bacon, sausage, jerky and packaged seafood.",
    subs: [
      { slug: "deli-meat", name: "Deli meat" },
      { slug: "bacon-sausage", name: "Bacon, sausage & hot dogs" },
      { slug: "jerky", name: "Jerky & meat snacks" },
      { slug: "seafood", name: "Seafood" },
      { slug: "meat-alternatives", name: "Meat alternatives" },
    ],
  },
  {
    slug: "meals",
    name: "Ready meals",
    blurb: "Boxed, instant and ready-to-eat meals.",
    subs: [
      { slug: "ready-meals", name: "Ready-to-eat meals" },
      { slug: "instant-noodles", name: "Instant noodles & cups" },
      { slug: "boxed-meals", name: "Boxed meals & mac and cheese" },
    ],
  },
  {
    slug: "baby-kids",
    name: "Baby & toddler",
    blurb: "Baby food, pouches and toddler snacks.",
    subs: [
      { slug: "baby-food", name: "Baby food & pouches" },
      { slug: "toddler-snacks", name: "Toddler snacks" },
    ],
  },
  {
    slug: "supplements",
    name: "Vitamins & supplements",
    blurb: "Gummies, vitamins and protein powders.",
    subs: [
      { slug: "vitamins", name: "Vitamins & gummies" },
      { slug: "protein-powder", name: "Protein powder" },
    ],
  },
  {
    slug: "other-aisle",
    name: "Other",
    blurb: "Products that don't fit another aisle yet.",
    subs: [{ slug: "other", name: "Other" }],
  },
];

export type CategoryRef = { aisle: Aisle; sub: Sub | null };

const BY_SLUG = new Map<string, CategoryRef>();
for (const aisle of AISLES) {
  BY_SLUG.set(aisle.slug, { aisle, sub: null });
  for (const sub of aisle.subs) BY_SLUG.set(sub.slug, { aisle, sub });
}

/** An aisle or subcategory by its slug, or null. */
export function findCategory(slug: string | null | undefined): CategoryRef | null {
  return slug ? (BY_SLUG.get(slug.toLowerCase()) ?? null) : null;
}

/** True for a subcategory slug (what a scan stores). */
export function isSubSlug(slug: unknown): slug is string {
  return typeof slug === "string" && !!BY_SLUG.get(slug)?.sub;
}

/** Every subcategory slug, for prompts and validation. */
export const SUB_SLUGS: string[] = AISLES.flatMap((a) => a.subs.map((s) => s.slug));

/** "Snacks › Chips" */
export function categoryLabel(slug: string | null | undefined): string | null {
  const c = findCategory(slug);
  if (!c) return null;
  return c.sub ? `${c.aisle.name} › ${c.sub.name}` : c.aisle.name;
}

/** Subcategory slugs a directory page covers: one for a subcategory, all of an aisle's for an aisle. */
export function slugsFor(ref: CategoryRef): string[] {
  return ref.sub ? [ref.sub.slug] : ref.aisle.subs.map((s) => s.slug);
}

/** Reads the model's answer ("chips", {"category":"chips"}, "Snacks > Chips") into a subcategory slug, or null. */
export function parseCategoryAnswer(text: string): string | null {
  const raw = text.trim();
  let value = raw;
  const start = raw.indexOf("{");
  if (start >= 0) {
    try {
      const o = JSON.parse(raw.slice(start, raw.lastIndexOf("}") + 1)) as { category?: unknown };
      if (typeof o.category === "string") value = o.category;
    } catch {
      // fall back to the plain text
    }
  }
  const v = value.toLowerCase().replace(/["'`]/g, "").trim();
  if (isSubSlug(v)) return v;
  const last = v.split(/[>›/]/).pop()?.trim() ?? "";
  if (isSubSlug(last)) return last;
  const byName = AISLES.flatMap((a) => a.subs).find((s) => s.name.toLowerCase() === last);
  return byName?.slug ?? null;
}

/** The prompt that asks the model to pick one subcategory for a product. */
export function categoryPrompt(input: { productName: string | null; ingredients: string[]; offCategories?: string | null }): string {
  const list = AISLES.map((a) => `${a.name}: ${a.subs.map((s) => `${s.slug} (${s.name})`).join(", ")}`).join("\n");
  return `Pick the ONE grocery category that best fits this packaged food or drink, the way a shopper would find it in the store.

Product: ${input.productName ?? "unknown"}
First ingredients: ${input.ingredients.slice(0, 12).join(", ") || "unknown"}
${input.offCategories ? `Open Food Facts categories: ${input.offCategories}\n` : ""}
Categories (aisle: slug (name), ...):
${list}

Rules: answer with a slug from the list exactly as written. Use "other" only when nothing else fits.
Return ONLY JSON: {"category": "<slug>"}`;
}
