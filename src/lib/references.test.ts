import { test } from "node:test";
import assert from "node:assert/strict";
import { candidateKeys, eNumbers, nameKey, referenceFacts, type OfficialRef } from "./references.ts";

const row = (r: Partial<OfficialRef>): OfficialRef => ({ source: "FDA", substance: "", name_key: "", e_number: null, used_for: null, status: null, ref_type: null, ref_value: null, ref_unit: null, note: null, ...r });

test("nameKey and candidate keys", () => {
  assert.equal(nameKey("Monosodium Glutamate (MSG)"), "monosodium glutamate");
  assert.deepEqual(candidateKeys("Color (Caramel Color, Annatto)"), ["color", "caramel color", "annatto"]);
});

test("eNumbers reads E and INS codes", () => {
  assert.deepEqual(eNumbers("flavour enhancer (E621), colour E 150d, INS 330"), ["E621", "E150D", "E330"]);
});

test("referenceFacts writes one line per matched ingredient", () => {
  const rows = [
    row({ source: "FDA", substance: "MONOSODIUM L-GLUTAMATE", name_key: "monosodium glutamate", used_for: "FLAVOR ENHANCER" }),
    row({ source: "EFSA", substance: "Glutamic acid and glutamates", name_key: "x", e_number: "E621", ref_type: "ADI", ref_value: "30", ref_unit: "mg/kg bw per day" }),
  ];
  const out = referenceFacts(["Monosodium Glutamate (E621)", "Salt"], rows);
  assert.equal(out.length, 1);
  assert.match(out[0], /FDA lists MONOSODIUM L-GLUTAMATE \(used for: FLAVOR ENHANCER\)/);
  assert.match(out[0], /EFSA set ADI for Glutamic acid and glutamates at 30 mg\/kg bw per day/);
});
