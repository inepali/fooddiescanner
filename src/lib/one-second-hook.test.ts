// The one-second hook rules (Dec 2026): finding first, word limit enforced in code, no false "first ingredient" claims.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HOOK_STYLES, hasBannedOpening } from "./hooks.ts";
import { addedSugars, dropFalseFirst, falseFirstClaim, leadFacts } from "./label-facts.ts";
import { finishScript, hasClosingCta, isFillerHook, narration, scriptProblems, trimToLimit, wordCount, MAX_WORDS, type VideoScript } from "./script.ts";
import { buildCopyPrompt, falseCopyClaim, parseCopy, withoutFalseClaims } from "./copy.ts";

// The real belVita label order and the script that averaged 3.2 s of watch time.
const belvita = (
  [["Whole grain blend", 85], ["rolled oats", 85], ["rye flakes", 85], ["enriched flour", 45], ["canola oil", 45], ["sugar", 25], ["whole grain wheat flour", 82],
    ["evaporated cane sugar", 25], ["dried blueberries", 75], ["malt syrup", 30], ["invert sugar", 25], ["salt", 50]] as [string, number][]
).map(([name, score]) => ({ name, score, reason: null }));
const input = { productName: "Nabisco Breakfast Biscuits", overall: 49, allergens: ["wheat", "soy"], ingredients: belvita };
const scene = (section: "hook" | "good" | "fair" | "poor" | "outro", voiceover: string) => ({ seconds: 5, visual: "v", section, voiceover });
const old: VideoScript = {
  title: "Belvita Blueberry Breakfast Biscuits: pros, cons and health risks",
  onScreenHook: "Belvita blueberry: the back label",
  scenes: [
    scene("hook", "Belvita blueberry biscuits are a warehouse store staple. I flipped the box over."),
    scene("good", "The best ingredients come first. Whole grain blend leads the list. Rolled oats and rye flakes follow, both minimally processed and rich in fiber."),
    scene("fair", "Now the downsides. Sugar is number twelve, evaporated cane sugar is fourteen, and invert sugar is seventeen. That's several forms of added sugar, which add calories without fiber or nutrients."),
    scene("poor", "What that means for you. Nutri-Score D and NOVA group 4, meaning ultra-processed. High added sugar is linked to weight gain and tooth decay, so limit it for kids and anyone watching blood sugar. Contains wheat and soy."),
    scene("outro", "By our scoring rubric, this one sits on the lower side, though whole grains are its real strength. Would you still buy it? Follow for the next label check."),
  ],
};
const filler = (n: number) => Array.from({ length: n }, (_, k) => `Rolled oats are number two on the list, fact ${k}.`).join(" ");
const good: VideoScript = {
  title: "Belvita: four kinds of added sugar",
  onScreenHook: "Four kinds of added sugar",
  scenes: [
    scene("hook", "Four kinds of added sugar in one breakfast biscuit. Here's every key ingredient on Belvita Blueberry."),
    scene("good", filler(8)),
    scene("fair", filler(8)),
    scene("poor", "High added sugar is linked to weight gain and tooth decay."),
    scene("outro", "By our rubric, it lands on the lower side. Breakfast or dessert? Follow for the next scan."),
  ],
};

test("lead facts are true, short, and come from the label", () => {
  assert.equal(addedSugars(belvita), 4);
  assert.equal(leadFacts(belvita)[0], "Four kinds of added sugar");
  assert.deepEqual(leadFacts([{ name: "Sugar", score: 20 }, { name: "Palm oil", score: 30 }]), ["Sugar is the first ingredient", "Only two ingredients"]);
  assert.deepEqual(leadFacts([{ name: "Milk", score: 80 }]), ["Just one ingredient"]);
  for (const f of leadFacts(belvita)) assert.ok(f.split(" ").length <= 6, f);
});

test("a wrong 'first ingredient' claim is caught, a right one is not", () => {
  const first = "Whole grain blend";
  assert.equal(falseFirstClaim("Sugar is the top ingredient and the biscuits are ultra-processed. More at fooddiescanner.com.", first), "Sugar is the top ingredient and the biscuits are ultra-processed.");
  assert.ok(falseFirstClaim("First ingredient? Sugar.", first));
  assert.equal(falseFirstClaim("Whole grain is the first ingredient. Sugar is number twelve.", first), null);
  assert.equal(falseFirstClaim("Sugar shows up near the top of the list.", first), null);
  assert.equal(falseFirstClaim("Sugar is the first ingredient.", "Sugar"), null);
  assert.equal(dropFalseFirst("Sugar is the first ingredient. Oats follow.", first), "Oats follow.");
});

test("captions: label order goes to the model, and a false claim never survives", () => {
  const p = buildCopyPrompt({ productName: "x", overall: 49, scriptTitle: null, ingredients: belvita });
  assert.match(p, /Listed first on the label: Whole grain blend/);
  assert.match(p, /sugar \(25, #6 on the label\)/);
  const copy = parseCopy(JSON.stringify({ tiktok: { title: "Belvita ingredients", description: "Sugar is the top ingredient. Full breakdown: fooddiescanner.com (link in bio)" }, instagram: { title: "i", description: "d" } }));
  assert.ok(falseCopyClaim(copy, "Whole grain blend"));
  const fixed = withoutFalseClaims(copy, "Whole grain blend");
  assert.equal(falseCopyClaim(fixed, "Whole grain blend"), null);
  assert.ok(fixed.tiktok.description.startsWith("Full breakdown: fooddiescanner.com (link in bio)"));
});

test("openings: setup lines are rejected, every style's examples pass", () => {
  for (const line of ["Belvita blueberry biscuits are a warehouse store staple. I flipped the box over.", "Omega 3-6-9 softgels. Let's read the label before you take them.", "The front says creamy Caesar. Let's check the ingredient list.", "I saw this snack and read the whole label before opening it."]) {
    assert.ok(hasBannedOpening(line), line);
  }
  for (const h of HOOK_STYLES) for (const e of h.examples) assert.ok(!hasBannedOpening(e), e);
  for (const t of ["Belvita blueberry: the back label", "Great Value Creamy Caesar, read honestly", "Omega 3-6-9 softgels: read the label", "", undefined]) assert.ok(isFillerHook(t, null), String(t));
  assert.ok(!isFillerHook("Four kinds of added sugar", null));
});

test("the old belVita script is sent back; the new shape passes", () => {
  const problems = scriptProblems(old, input).join("\n");
  assert.match(problems, /setup, not a finding/);
  assert.match(problems, /onScreenHook/);
  assert.match(problems, /too short/); // 134 words: under a minute
  assert.deepEqual(scriptProblems(good, input), []);
});

test("the word limit always holds, and the finding, question and follow line stay", () => {
  const done = finishScript(old, input);
  assert.ok(wordCount(done) <= MAX_WORDS, `${wordCount(done)} words`);
  assert.equal(done.onScreenHook, "Four kinds of added sugar");
  assert.ok(narration(done).startsWith("Four kinds of added sugar in Nabisco Breakfast Biscuits."));
  assert.ok(hasClosingCta(narration(done)));
  assert.match(narration(done), /lower side/);
  const mine: VideoScript = { title: "t", scenes: [scene("hook", "Hi."), { ...scene("poor", "word ".repeat(300).trim()), edited: true }, scene("outro", "Ok. Buy it? Follow for more.")] };
  assert.equal(narration(trimToLimit(mine)), narration(mine)); // your own words are never cut
  assert.equal(trimToLimit(good).scenes[0], good.scenes[0]);
  const long: VideoScript = { ...good, scenes: good.scenes.map((sc) => (sc.section === "good" ? { ...sc, voiceover: filler(40) } : sc)) };
  const cut = trimToLimit(long);
  assert.ok(wordCount(cut) <= MAX_WORDS, `${wordCount(cut)} words`);
  assert.equal(cut.scenes[0], good.scenes[0]);
  assert.ok(hasClosingCta(narration(cut)));
});

import { videoFileSlug } from "./render-options.ts";

test("video file names carry the search words", () => {
  assert.equal(videoFileSlug("belvita blueberry breakfast biscuits ingredients", "Nabisco Breakfast Biscuits"), "belvita-blueberry-breakfast-biscuits-ingredients");
  assert.equal(videoFileSlug(undefined, "Kirkland Signature Organic Reduced-Fat Milk, Half Gallon (2 pack)"), "kirkland-signature-organic-reduced-fat-milk-ingredients");
  assert.equal(videoFileSlug("", null), "ingredient-check");
  assert.equal(videoFileSlug("Crème brûlée yogurt!", null), "creme-brulee-yogurt");
  assert.ok(videoFileSlug("a ".repeat(50), null).length <= 60);
});
