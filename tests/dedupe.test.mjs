import test from "node:test";
import assert from "node:assert/strict";
import {
  findDuplicates, mergeInto, normalizeCallsign, scanDuplicates, sharedIdsMessage
} from "../web/js/dedupe.mjs";

const row = (id, callsign, ids = "", note = "") => ({ id, callsign, ids, note });

test("callsign normalization: case, spaces, ё/ы and Latin look-alikes", () => {
  assert.equal(normalizeCallsign("  Вова  "), "вова");
  assert.equal(normalizeCallsign("Дід   Мороз"), "дід мороз");
  assert.equal(normalizeCallsign("Ёжик"), normalizeCallsign("ежик"));
  assert.equal(normalizeCallsign("Рыба"), normalizeCallsign("риба"));
  // "Сокіл" typed with Latin C, o, i
  assert.equal(normalizeCallsign("Coкiл"), normalizeCallsign("Сокіл"));
  assert.equal(normalizeCallsign("BOXHA"), normalizeCallsign("вохна"));
  assert.equal(normalizeCallsign("TEMP"), normalizeCallsign("темр"));
});

test("exact duplicate: same callsign and the same set of IDs, order does not matter", () => {
  const rows = [row("r1", "Вова", "9/30/265")];
  assert.equal(findDuplicates(rows, { callsign: "вова", ids: "265/9/30" }).exact, rows[0]);
  assert.equal(findDuplicates(rows, { callsign: "Вова", ids: "9/30" }).exact, null);
  // Without IDs
  assert.equal(findDuplicates([row("r1", "Диба")], { callsign: "диба", ids: "" }).exact?.id, "r1");
  // "?" with the same IDs is an exact duplicate too
  assert.equal(findDuplicates([row("r1", "?", "56")], { callsign: "?", ids: "56" }).exact?.id, "r1");
});

test("same callsign with other IDs is a warning, but not for '?'", () => {
  const known = findDuplicates([row("r1", "Вова", "56")], { callsign: "Вова", ids: "57" });
  assert.deepEqual(known.sameCallsign.map((r) => r.id), ["r1"]);
  assert.deepEqual(known.sharedIds, []);
  const unknown = findDuplicates([row("r1", "?", "88")], { callsign: "?", ids: "94" });
  assert.deepEqual(unknown.sameCallsign, []);
  assert.deepEqual(unknown.sharedIds, []);
});

test("the same ID under another callsign is information only, with wording for '?'", () => {
  const typedKnown = findDuplicates([row("r1", "?", "56")], { callsign: "Вова", ids: "56" });
  assert.equal(typedKnown.exact, null);
  assert.deepEqual(typedKnown.sameCallsign, []);
  assert.equal(sharedIdsMessage(typedKnown.sharedIds[0]), "ID 56 вже є під невідомим позивним (?)");

  const typedUnknown = findDuplicates([row("r1", "Вова", "56/7")], { callsign: "?", ids: "56" });
  assert.equal(sharedIdsMessage(typedUnknown.sharedIds[0]), "ID 56 вже належить Вова");

  const two = findDuplicates([row("r1", "Лис", "5/6/7")], { callsign: "Вова", ids: "6/7" });
  assert.equal(sharedIdsMessage(two.sharedIds[0]), "ID 6, 7 вже належать Лис");

  // Two different unknowns sharing an ID
  const unknowns = findDuplicates([row("r1", "?", "56/7")], { callsign: "?", ids: "56" });
  assert.equal(unknowns.sharedIds.length, 1);
});

test("merge keeps existing IDs first and joins different notes", () => {
  assert.deepEqual(mergeInto(row("r1", "Вова", "56/7", "a"), row("r2", "Вова", "7/8", "b")), { ids: "56/7/8", note: "a; b" });
  assert.deepEqual(mergeInto(row("r1", "Вова", "", ""), row("r2", "Вова", "8", "b")), { ids: "8", note: "b" });
  assert.deepEqual(mergeInto(row("r1", "Вова", "8", "x"), row("r2", "Вова", "8", "x")), { ids: "8", note: "x" });
});

test("scan marks only exact duplicates", () => {
  const rows = [
    row("r1", "Вова", "56/7"), row("r2", "вова", "7/56"),
    row("r3", "Лис", "1"), row("r4", "Лис", "2"),
    row("r5", "?", "88"), row("r6", "?", "94"), row("r8", "?", "88"),
    row("r7", "Борис", "3")
  ];
  const issues = scanDuplicates(rows);
  assert.equal(issues.get("r1"), "r2");
  assert.equal(issues.get("r2"), "r1");
  assert.equal(issues.get("r5"), "r8");
  assert.equal(issues.get("r8"), "r5");
  for (const id of ["r3", "r4", "r6", "r7"]) assert.equal(issues.has(id), false);
});
