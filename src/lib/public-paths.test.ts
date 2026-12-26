import assert from "node:assert/strict";
import { test } from "node:test";
import { AISLES } from "./categories.ts";
import { publicPaths } from "./public-paths.ts";

test("a scan without a category refreshes its report, home and the directory", () => {
  assert.deepEqual(publicPaths("x", null, undefined, "not-a-category"), ["/p/x", "/", "/c"]);
});

test("a category refreshes its whole aisle, since those pages show each other's counts", () => {
  const aisle = AISLES[0];
  const paths = publicPaths("x", aisle.subs[0].slug);
  assert.ok(paths.includes(`/c/${aisle.slug}`));
  for (const s of aisle.subs) assert.ok(paths.includes(`/c/${s.slug}`));
  assert.ok(!paths.includes(`/c/${AISLES[1].slug}`));
});

test("moving a scan refreshes the old and the new aisle, each path once", () => {
  const paths = publicPaths("x", AISLES[0].subs[0].slug, AISLES[1].subs[0].slug);
  assert.ok(paths.includes(`/c/${AISLES[0].slug}`) && paths.includes(`/c/${AISLES[1].slug}`));
  assert.equal(new Set(paths).size, paths.length);
});
