import { test } from "node:test";
import assert from "node:assert/strict";
import { youtubeChapters } from "./compare-copy.ts";
import type { CompareScript } from "./compare-script.ts";

const w = (n: number) => Array.from({ length: n }, () => "w").join(" ");
const script: CompareScript = {
  title: "T",
  verdict: { winner: 1, ranking: [1, 2], summary: "" },
  scenes: [
    { section: "hook", product: null, seconds: 6, voiceover: w(15) },
    { section: "intro", product: 1, seconds: 8, voiceover: w(30) },
    { section: "intro", product: 2, seconds: 8, voiceover: w(30) },
    { section: "round", product: 1, seconds: 10, voiceover: w(40), round: "Added sugar" },
    { section: "round", product: 2, seconds: 10, voiceover: w(40), round: "Added sugar" },
    { section: "verdict", product: 1, seconds: 20, voiceover: w(60) },
    { section: "outro", product: null, seconds: 5, voiceover: w(10) },
  ],
};
const words = Array.from({ length: 225 }, (_, i) => ({ start: i * 0.4 }));

test("chapters start at 0:00, merge short ones, need at least 3", () => {
  const c = youtubeChapters(script, ["Alpha", "Beta"], words);
  assert.equal(c[0], "0:00 Intro");
  assert.ok(c.includes("0:18 Meet Beta"));
  assert.equal(c.filter((x) => x.endsWith("Round: Added sugar")).length, 1);
  assert.ok(c.some((x) => x.endsWith("The verdict")));
  assert.ok(!c.some((x) => x.endsWith("What to look for"))); // only 4 s long
  assert.deepEqual(youtubeChapters(script, ["A", "B"], []), []);
});
