import { test } from "node:test";
import assert from "node:assert/strict";
import { applyEdits, parseRefine, secondsFor } from "./script-edit.ts";
import { ensureHook, fixCounts, parseScript, type VideoScript } from "./script.ts";

const saved: VideoScript = {
  title: "Oreo, honestly",
  scenes: [
    { seconds: 4, visual: "pack on shelf", voiceover: "Looks harmless, right?", section: "hook", photo: 1 },
    { seconds: 8, visual: "close up", voiceover: "Sugar is number two on the label.", section: "poor" },
    { seconds: 6, visual: "hand", voiceover: "Do you eat this? Comment your answer.", section: "outro" },
  ],
  next: { product: "Chips Ahoy", why: "Same aisle", teaser: "Tomorrow: Chips Ahoy." },
};

test("applyEdits keeps untouched lines, marks changed and new ones, drops emptied ones", () => {
  const out = applyEdits(saved, {
    title: "  ",
    scenes: [
      { from: 0, voiceover: "Looks harmless, right?" },
      { from: 1, voiceover: "Sugar is number two. That's a lot of sugar for one cookie." },
      { section: "poor", voiceover: "I bought these at Costco." },
      { from: 2, voiceover: "" },
    ],
  });
  assert.equal(out.title, "Oreo, honestly"); // blank title keeps the old one
  assert.equal(out.scenes.length, 3);
  assert.deepEqual(out.scenes[0], saved.scenes[0]); // untouched: same visual, photo, seconds, no flag
  assert.equal(out.scenes[1].edited, true);
  assert.equal(out.scenes[1].visual, "close up");
  assert.equal(out.scenes[1].seconds, secondsFor(out.scenes[1].voiceover));
  assert.equal(out.scenes[2].edited, true);
  assert.equal(out.next?.product, "Chips Ahoy");
  assert.throws(() => applyEdits(saved, { scenes: [{ voiceover: " " }] }));
});

test("edited lines survive the count fixer and the closing-line check", () => {
  const s: VideoScript = { title: "T", scenes: [{ seconds: 5, visual: "v", voiceover: "My five worst picks. Bye.", edited: true }] };
  assert.equal(fixCounts(s, 3, 1).scenes[0].voiceover, "My five worst picks. Bye.");
  assert.equal(ensureHook(s), s);
});

test("parseRefine changes one line or every line, and rejects a changed line count", () => {
  const one = parseRefine('{"voiceover":"Sugar is second. So: lots of it."}', { script: saved, scene: 1, productName: "Oreo", ingredients: [] });
  assert.equal(one.scenes[1].voiceover, "Sugar is second. So: lots of it.");
  assert.equal(one.scenes[1].edited, true);
  assert.deepEqual(one.scenes[0], saved.scenes[0]);
  const all = parseRefine('{"lines":["A?","B.","C? Comment your answer."]}', { script: saved, productName: null, ingredients: [] });
  assert.deepEqual(all.scenes.map((s) => s.voiceover), ["A?", "B.", "C? Comment your answer."]);
  assert.throws(() => parseRefine('{"lines":["only one"]}', { script: saved, productName: null, ingredients: [] }));
});

test("parseScript reads tomorrow's scan and keeps it through a save", () => {
  const out = parseScript('{"title":"T","scenes":[{"seconds":4,"visual":"a","voiceover":"x"}],"next_scan":{"product":"Rao\'s Marinara","why":"Same brand","teaser":"Tomorrow: the marinara."}}');
  assert.equal(out.next?.product, "Rao's Marinara");
  assert.equal(parseScript(JSON.stringify(out)).next?.teaser, "Tomorrow: the marinara.");
  assert.equal(parseScript('{"title":"T","scenes":[{"seconds":4,"visual":"a","voiceover":"x"}],"next_scan":{"why":"no product"}}').next, undefined);
});

test("tomorrow's scan keeps its list id through a save, and reads a model ref", () => {
  const id = "0b0f7a2e-1111-4a4a-9c9c-123456789abc";
  const saved = parseScript(JSON.stringify({ title: "T", scenes: [{ seconds: 4, visual: "a", voiceover: "x" }], next: { product: "P", why: "", teaser: "", store: "Aldi", targetId: id } }));
  assert.equal(saved.next?.targetId, id);
  assert.equal(saved.next?.store, "Aldi");
  const fromModel = parseScript('{"title":"T","scenes":[{"seconds":4,"visual":"a","voiceover":"x"}],"next_scan":{"target":"T4","product":"P","store":"Costco","why":"w","teaser":"t"}}');
  assert.equal(fromModel.next?.targetId, "T4");
});

import { GENERIC_TEASER, hideNextName, loadedWord, namesProduct } from "./script.ts";

test("tomorrow's teaser never names the product, its brand or its store", () => {
  assert.ok(namesProduct("Tomorrow: Chips Ahoy.", "Chips Ahoy"));
  assert.ok(namesProduct("Tomorrow: Rao's sauce, head to head.", "Rao's Marinara"));
  assert.ok(!namesProduct("Tomorrow: another bag of chips.", "Chips Ahoy")); // category word, not the brand
  assert.ok(!namesProduct("Tomorrow: a store-brand version.", "Kirkland Signature Granola"));
  assert.ok(!namesProduct("Rao's again tomorrow", "Rao's Marinara", "Rao's Arrabbiata")); // same brand as today's product

  const s = hideNextName(saved);
  assert.equal(s.next?.teaser, GENERIC_TEASER);
  assert.equal(s.next?.product, "Chips Ahoy"); // the admin still sees the pick

  const spoken: VideoScript = {
    title: "T",
    scenes: [{ seconds: 8, visual: "v", voiceover: "Mostly fine. Tomorrow: Chips Ahoy. Do you eat this?", section: "outro" }],
    next: { product: "Chips Ahoy", why: "", teaser: "Tomorrow: another cookie from the same aisle." },
  };
  assert.equal(hideNextName(spoken).scenes[0].voiceover, "Mostly fine. Tomorrow: another cookie from the same aisle. Do you eat this?");

  const byStore = hideNextName({ ...spoken, scenes: [], next: { product: "Granola", store: "Costco", why: "", teaser: "Tomorrow: the Costco one." } });
  assert.equal(byStore.next?.teaser, GENERIC_TEASER);

  const clean: VideoScript = { ...spoken, scenes: [{ seconds: 4, visual: "v", voiceover: "Tomorrow: another cookie from the same aisle." }] };
  assert.equal(hideNextName(clean), clean); // nothing to hide: untouched
  const mine: VideoScript = { ...spoken, scenes: [{ ...spoken.scenes[0], edited: true }] };
  assert.equal(hideNextName(mine).scenes[0].voiceover, mine.scenes[0].voiceover); // your own words stay
});

test("loaded words are caught; neutral ones are not", () => {
  const one = (voiceover: string, edited = false): VideoScript => ({ title: "T", scenes: [{ seconds: 4, visual: "v", voiceover, edited }] });
  assert.equal(loadedWord(one("The shocking truth about this cereal.")), "shocking");
  assert.equal(loadedWord(one("Toxic? No. But it is worth knowing.")), "Toxic");
  assert.equal(loadedWord(one("Sugar is third on the label, so there is a fair amount.")), null);
  assert.equal(loadedWord(one("Shocking, I know.", true)), null);
});
