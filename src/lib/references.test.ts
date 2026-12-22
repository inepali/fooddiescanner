import { test } from "node:test";
import assert from "node:assert/strict";
import { candidateKeys, eNumbers, fetchOfficialFacts, missingFact, nameKey, officialFacts, parseOfficialCheck, pickFacts, saysAgency, type OfficialFact, type OfficialRef } from "./references.ts";
import { buildPrompt, factsFor, parseScript, scriptProblems, trimToLimit, wordCount, type ScriptInput, type VideoScript } from "./script.ts";
import { applyEdits } from "./script-edit.ts";
import { buildComparePrompt, parseCompareScript } from "./compare-script.ts";

const row = (r: Partial<OfficialRef>): OfficialRef => ({ source: "FDA", substance: "", name_key: "", e_number: null, used_for: null, status: null, ref_type: null, ref_value: null, ref_unit: null, note: null, ...r });

test("nameKey and candidate keys", () => {
  assert.equal(nameKey("Monosodium Glutamate (MSG)"), "monosodium glutamate");
  assert.deepEqual(candidateKeys("Color (Caramel Color, Annatto)"), ["color", "caramel color", "annatto"]);
});

test("eNumbers reads E and INS codes", () => {
  assert.deepEqual(eNumbers("flavour enhancer (E621), colour E 150d, INS 330"), ["E621", "E150D", "E330"]);
});

const adi = (substance: string, name_key: string, ref_value: string, extra: Partial<OfficialRef> = {}) =>
  row({ source: "EFSA", substance, name_key, ref_type: "ADI", ref_value, ref_unit: "mg/kg bw/day", note: "EFSA 2014", ...extra });

test("US label names find the agencies' names for the same substance", () => {
  const has = (label: string, key: string) => assert.ok(candidateKeys(label).includes(key), `${label} -> ${candidateKeys(label)}`);
  has("Soy Lecithin", "lecithin");
  has("organic cane sugar", "sucrose");
  has("CONTAINS 2% OR LESS OF: SEA SALT", "salt");
  has("Potassium sorbate as a preservative", "potassium sorbate");
  has("FD&C Yellow #6 Lake", "sunset yellow fcf");
  has("Red 40", "allura red ac");
  has("Vegetable oil (palm oil, TBHQ)", "tertiary butyl hydroquinone");
});

test("words that change the substance are kept", () => {
  assert.deepEqual(candidateKeys("hydrogenated palm oil"), ["hydrogenated palm oil"]);
  assert.deepEqual(candidateKeys("onion powder"), ["onion powder"]);
  assert.ok(!candidateKeys("Red 3").includes("red 3"), "the loaded FDA status for Red 3 is out of date");
});

test("an additive limit is a useful fact with the adult amount worked out", () => {
  const [f] = officialFacts(["Yellow 6"], [adi("Sunset Yellow FCF", "sunset yellow fcf", "4")]);
  assert.equal(f.useful, true);
  assert.match(f.text, /4 mg per kg of body weight, about 280 mg a day for a 70 kg \(154 lb\) adult \(2014\)/);
  assert.match(officialFacts(["Yellow 5"], [adi("Tartrazine", "tartrazine", "<= 7.5")])[0].text, /about 525 mg/);
});

test("rows that would mislead viewers are left out", () => {
  const rows = [
    row({ source: "EFSA", substance: "Iron", name_key: "iron", ref_type: "UL", ref_value: "5", ref_unit: "mg/day", note: "EFSA 2024" }),
    row({ source: "EFSA", substance: "Iron", name_key: "iron", ref_type: "PRI", ref_value: "7", ref_unit: "mg/day" }),
    adi("Xanthan gum", "xanthan gum", "", { ref_value: null }),
    row({ substance: "annatto seed", name_key: "annatto", status: "flavoring judged GRAS by industry panel (FEMA), not FDA-reviewed" }),
  ];
  assert.deepEqual(officialFacts(["Iron", "Xanthan gum", "Annatto"], rows), []);
  assert.equal(officialFacts(["Riboflavin"], [adi("Riboflavin", "riboflavin", "0.5")])[0].useful, false);
  assert.equal(officialFacts(["DATEM"], [adi("DATEM", "datem", "600")])[0].useful, false);
});

test("the newest opinion wins, and an ambiguous E-number is not guessed", () => {
  const two = [adi("X", "x", "9", { note: "EFSA 2009" }), adi("X", "x", "3", { note: "EFSA 2020" })];
  const facts = officialFacts(["X"], two);
  assert.equal(facts.length, 1);
  assert.match(facts[0].text, /of 3 mg/);
  const clash = [adi("Erythrosine B", "erythrosine b", "0.1", { e_number: "E127" }), adi("Ponceau 4R", "ponceau 4r", "0.7", { e_number: "E127" })];
  assert.deepEqual(officialFacts(["Colour E127"], clash), []);
});

const fact = (ingredient: string, useful: boolean, agency: "FDA" | "EFSA" = "EFSA"): OfficialFact => ({ ingredient, agency, useful, text: `${agency} fact on ${ingredient}` });

test("useful facts come first, then the featured ingredients", () => {
  const picked = pickFacts([fact("salt", false, "FDA"), fact("gum", false, "FDA"), fact("Yellow 6", true), fact("BHT", true)], ["BHT", "salt"]);
  assert.deepEqual(picked.map((f) => f.ingredient), ["BHT", "Yellow 6", "salt"]);
});

test("naming the agency is recognised however it is spoken", () => {
  for (const t of ["The FDA approved it.", "Europe's food safety agency caps it.", "The European Food Safety Authority set a limit.", "EFSA says so."]) assert.ok(saysAgency(t), t);
  assert.ok(!saysAgency("Food safety matters in Europe."));
  assert.equal(missingFact("Nothing here.", [fact("a", false)]), null);
  assert.equal(missingFact("The FDA lists it.", [fact("a", true)])?.ingredient, "a");
});

const input: ScriptInput = {
  productName: "Cheese puffs", overall: 30, allergens: [],
  ingredients: [{ name: "Corn", score: 70, reason: null }, { name: "Yellow 6", score: 20, reason: null }, { name: "Salt", score: 50, reason: null }],
  officialCheck: { ok: true, facts: [fact("Yellow 6", true), fact("Salt", false, "FDA"), fact("Corn", true)] },
};
const scene = (section: "hook" | "good" | "fair" | "poor" | "outro", voiceover: string) => ({ seconds: 5, visual: "v", section, voiceover });

test("a script must name the agency only when there is a useful fact", () => {
  assert.equal(factsFor(input.officialCheck, input.ingredients).find((f) => f.ingredient === "Corn")?.useful, false);
  assert.match(buildPrompt(input), /REQUIRED: put exactly one/);
  assert.match(buildPrompt(input), /\[SAY ONE OF THESE\] Yellow 6/);
  const plain = { ...input, officialCheck: { ok: true, facts: [fact("Salt", false, "FDA")] } };
  assert.doesNotMatch(buildPrompt(plain), /REQUIRED: put exactly one/);
  assert.doesNotMatch(buildPrompt({ ...input, officialCheck: { ok: false, facts: [] } }), /OFFICIAL REFERENCES/);
  const script: VideoScript = { title: "t", scenes: [scene("hook", "Corn comes first."), scene("fair", "Yellow 6 is a dye.")] };
  assert.ok(scriptProblems(script, input).some((p) => p.includes("agency")));
  assert.ok(!scriptProblems(script, plain).some((p) => p.includes("agency")));
  script.scenes[1].voiceover = "Europe's food safety agency caps Yellow 6.";
  assert.ok(!scriptProblems(script, input).some((p) => p.includes("agency")));
});

test("trimming keeps the agency sentence while there is anything else to cut", () => {
  const long: VideoScript = { title: "t", scenes: [scene("hook", "Hook."), scene("fair", `First point here. ${"Another filler sentence goes here. ".repeat(20)}Europe's food safety agency caps this dye.`), scene("outro", "Fine. Buy it? Follow for more.")] };
  const out = trimToLimit(long, 40);
  assert.ok(wordCount(out) <= 40);
  assert.match(out.scenes[1].voiceover, /^First point here\..*food safety agency/);
});

test("the check is saved with the script and survives hand edits", () => {
  const saved = parseScript(JSON.stringify({ title: "t", scenes: [scene("hook", "Hi there.")], officialCheck: input.officialCheck }));
  assert.deepEqual(saved.officialCheck, input.officialCheck);
  assert.deepEqual(applyEdits(saved, { scenes: [{ from: 0, voiceover: "New words." }] }).officialCheck, input.officialCheck);
  assert.equal(parseOfficialCheck({ facts: [] }), undefined);
});

test("comparisons get each product's useful facts and keep them when saved", () => {
  const p = { name: "A", overall: 30, allergens: [], ingredients: input.ingredients, officialCheck: input.officialCheck };
  const prompt = buildComparePrompt([p, { ...p, name: "B", officialCheck: undefined }]);
  assert.equal(prompt.match(/- Official reference: /g)?.length, 1);
  assert.match(prompt, /REQUIRED: use at least one/);
  assert.doesNotMatch(buildComparePrompt([{ ...p, officialCheck: undefined }, { ...p, officialCheck: undefined }]), /Official reference/);
  assert.ok(parseCompareScript(JSON.stringify({ scenes: [{ section: "hook", voiceover: "x" }], officialCheck: input.officialCheck }), 2).officialCheck);
});

test("a failed lookup is reported, not mistaken for no match", async () => {
  const db = (res: unknown) => ({ from: () => ({ select: () => ({ in: () => ({ limit: async () => res }) }) }) }) as never;
  assert.deepEqual(await fetchOfficialFacts(db({ data: null, error: { message: "down" } }), ["Salt"]), { ok: false, facts: [] });
  assert.deepEqual(await fetchOfficialFacts(db({ data: [], error: null }), ["Salt"]), { ok: true, facts: [] });
});
