import { test } from "node:test";
import assert from "node:assert/strict";
import { fitHeadline, parseDesign } from "./thumbnail.ts";
import { parseIdeas } from "./thumbnail-ideas.ts";
import { youtubeThumbnailError } from "./social-platforms.ts";

const measure = (s: string) => s.length * 50; // 50 px per letter at 100px
const box = { width: 1000, height: 400, maxLines: 3, maxSize: 300, lineHeight: 1 };

test("the headline is broken where it can be biggest, and always fits", () => {
  const r = fitHeadline("WHICH ONE WINS", measure, box);
  assert.equal(r.lines.length, 2);
  assert.equal(r.size, 200);
  for (const text of ["A", "SAME AISLE VERY DIFFERENT LABELS TODAY", "SUPERCALIFRAGILISTICEXPIALIDOCIOUS"]) {
    const f = fitHeadline(text, measure, box);
    assert.equal(f.lines.join(" "), text);
    assert.ok(f.size > 0 && f.lines.length * f.size <= 400);
    assert.ok(f.lines.every((l) => (measure(l) * f.size) / 100 <= 1000));
  }
  assert.deepEqual(fitHeadline("  ", measure, box).lines, []);
});

test("designs are made safe", () => {
  const d = parseDesign({ layout: "toString", palette: "night", spotlight: 9, headline: "x".repeat(99), photos: [{ mediaId: "../x", zoom: 50, x: -1 }] }, 2);
  assert.equal(d.layout, "versus");
  assert.equal(d.palette, "night");
  assert.equal(d.spotlight, 2);
  assert.equal(d.headline.length, 40);
  assert.deepEqual(d.photos, [{ mediaId: null, zoom: 3, x: 0, y: 0.5 }, { mediaId: null, zoom: 1, x: 0.5, y: 0.5 }]);
  assert.equal(parseDesign(null, 3).photos.length, 3);
});

test("AI ideas: claims about safety are dropped, a highlight must be in the headline", () => {
  const ideas = parseIdeas(
    '```json\n{"ideas":[{"headline":"This is toxic"},{"headline":"Check ingredient #2","highlight":"ingredient","layout":"spotlight","spotlight":2,"palette":"alert"},{"headline":"One clear winner","highlight":"loser"}]}\n```',
    2,
  );
  assert.equal(ideas.length, 2);
  assert.deepEqual(ideas[0], { headline: "CHECK INGREDIENT #2", highlight: "INGREDIENT", layout: "spotlight", spotlight: 2, palette: "alert" });
  assert.equal(ideas[1].highlight, "");
  assert.throws(() => parseIdeas("sorry", 2));
  assert.throws(() => parseIdeas('{"ideas":[]}', 2));
});

test("YouTube thumbnail errors say what to do", () => {
  assert.match(youtubeThumbnailError(403, "forbidden"), /youtube\.com\/verify/);
  assert.match(youtubeThumbnailError(429, "x"), /later/);
  assert.match(youtubeThumbnailError(400, "bad image"), /bad image/);
});
