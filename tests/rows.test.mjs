import test from "node:test";
import assert from "node:assert/strict";
import { parseDataLine, parsePastedRows, validateRow } from "../web/js/rows.mjs";

test("a data line splits at the first word of digits and '/'", () => {
  assert.deepEqual(parseDataLine("Черкес 9/30/265 АРХІП ще виходив"), { callsign: "Черкес", ids: "9/30/265", note: "АРХІП ще виходив" });
  assert.deepEqual(parseDataLine("Бек/Первий 37"), { callsign: "Бек/Первий", ids: "37", note: "" });
  assert.deepEqual(parseDataLine("? 88"), { callsign: "?", ids: "88", note: "" });
  assert.deepEqual(parseDataLine("Дід Мороз 12 (новий) 5"), { callsign: "Дід Мороз", ids: "12", note: "(новий) 5" });
  assert.deepEqual(parseDataLine("Черкес 9/30/265 (примітка)"), { callsign: "Черкес", ids: "9/30/265", note: "примітка" });
  assert.deepEqual(parseDataLine('"Сокіл 52/61"'), { callsign: "Сокіл", ids: "52/61", note: "" });
});

test("a line without IDs is a callsign only", () => {
  assert.deepEqual(parseDataLine("Диба"), { callsign: "Диба", ids: "", note: "" });
  assert.deepEqual(parseDataLine("Бек Первий"), { callsign: "Бек Первий", ids: "", note: "" });
  // A number as the first word is part of the callsign, not IDs.
  assert.deepEqual(parseDataLine("12 стільців"), { callsign: "12 стільців", ids: "", note: "" });
});

test("pasted text: lines, tabs and blank lines", () => {
  assert.deepEqual(parsePastedRows("Черкес 9/30/265 АРХІП\r\n\r\nДиба\t11/47/94\tпримітка"), [
    { callsign: "Черкес", ids: "9/30/265", note: "АРХІП" },
    { callsign: "Диба", ids: "11/47/94", note: "примітка" }
  ]);
});

test("row validation: callsign required, ? needs an ID, IDs normalized", () => {
  assert.deepEqual(validateRow({ callsign: " Черкес ", ids: "09/30", note: " x " }), {
    ok: true, value: { callsign: "Черкес", ids: "9/30", note: "x" }, errors: {}
  });
  assert.equal(validateRow({ callsign: "Черкес", ids: "", note: "" }).ok, true);
  assert.ok(validateRow({ callsign: " ", ids: "5", note: "" }).errors.callsign);
  assert.ok(validateRow({ callsign: "?", ids: "", note: "" }).errors.ids);
  assert.ok(validateRow({ callsign: "Лис", ids: "7a", note: "" }).errors.ids);
});
