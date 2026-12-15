import { test } from "node:test";
import assert from "node:assert/strict";
import { AISLES, SUB_SLUGS, categoryLabel, categoryPrompt, findCategory, isSubSlug, parseCategoryAnswer, slugsFor } from "./categories.ts";

test("every aisle and category slug is unique and URL-safe", () => {
  const all = AISLES.flatMap((a) => [a.slug, ...a.subs.map((s) => s.slug)]);
  assert.equal(new Set(all).size, all.length);
  for (const slug of all) assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  for (const a of AISLES) assert.ok(a.subs.length > 0, a.slug);
});

test("findCategory resolves aisles and categories; slugsFor covers the aisle", () => {
  const chips = findCategory("chips")!;
  assert.equal(chips.aisle.slug, "snacks");
  assert.equal(chips.sub?.name, "Chips");
  const snacks = findCategory("snacks")!;
  assert.equal(snacks.sub, null);
  assert.ok(slugsFor(snacks).includes("chips") && slugsFor(snacks).includes("cookies"));
  assert.deepEqual(slugsFor(chips), ["chips"]);
  assert.equal(findCategory("nope"), null);
  assert.equal(categoryLabel("yogurt"), "Dairy & alternatives › Yogurt");
});

test("only categories (not aisles) can be stored on a scan", () => {
  assert.ok(isSubSlug("cereal"));
  assert.ok(!isSubSlug("breakfast"));
  assert.ok(!isSubSlug(42));
  assert.ok(SUB_SLUGS.includes("other"));
});

test("parseCategoryAnswer reads JSON, plain slugs and names; rejects the rest", () => {
  assert.equal(parseCategoryAnswer('{"category": "chips"}'), "chips");
  assert.equal(parseCategoryAnswer("```json\n{\"category\":\"Cereal\"}\n```"), "cereal");
  assert.equal(parseCategoryAnswer("Snacks > chips"), "chips");
  assert.equal(parseCategoryAnswer('{"category":"Yogurt"}'), "yogurt");
  assert.equal(parseCategoryAnswer('{"category":"snacks"}'), null); // an aisle, not a category
  assert.equal(parseCategoryAnswer("pet food"), null);
});

test("categoryPrompt lists every category slug", () => {
  const p = categoryPrompt({ productName: "Cheerios", ingredients: ["Whole grain oats"] });
  for (const slug of SUB_SLUGS) assert.ok(p.includes(slug), slug);
  assert.match(p, /Cheerios/);
});
