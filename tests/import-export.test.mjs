import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildExport, documentSize, documentUsage, exportFileName, valueSize } from "../web/js/export.mjs";
import { EMPTY_FILE_ERROR, NO_DATA_ERROR, parseImport, planImport, planSignature, sameTitle } from "../web/js/import.mjs";
import { workspaceToModel } from "../web/js/model.mjs";
import { createOps } from "../web/js/ops.mjs";

const strip = (rows) => rows.map(({ line, callsign, ids, note }) => ({ line, callsign, ids, note }));

test("import: title, frequencies, data lines, BOM, CRLF, blank lines", () => {
  const parsed = parseImport("﻿Північ\r\n\r\n165.150/149.700\r\n\r\nЧеркес 9/30/265 АРХІП ще виходив\r\nБек/Первий 37\r\nДиба\r\n? 88\r\n? 94\r\n");
  assert.equal(parsed.title, "Північ");
  assert.equal(parsed.freqs, "165.150/149.700");
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(strip(parsed.rows), [
    { line: 5, callsign: "Черкес", ids: "9/30/265", note: "АРХІП ще виходив" },
    { line: 6, callsign: "Бек/Первий", ids: "37", note: "" },
    { line: 7, callsign: "Диба", ids: "", note: "" },
    { line: 8, callsign: "?", ids: "88", note: "" },
    { line: 9, callsign: "?", ids: "94", note: "" }
  ]);
});

test("import: frequencies are optional; quotes, notes in brackets, leading zeros", () => {
  const parsed = parseImport('"Північ"\n\nЧеркес 009/30 (примітка в дужках)\n"Сокіл 52/61"\nДід Мороз 12 новий');
  assert.equal(parsed.title, "Північ");
  assert.equal(parsed.freqs, "");
  assert.deepEqual(strip(parsed.rows), [
    { line: 3, callsign: "Черкес", ids: "9/30", note: "примітка в дужках" },
    { line: 4, callsign: "Сокіл", ids: "52/61", note: "" },
    { line: 5, callsign: "Дід Мороз", ids: "12", note: "новий" }
  ]);
  // A second line that is not a frequency is data.
  assert.equal(parseImport("Назва\n165.150 Вова").rows[0].callsign, "165.150 Вова");
});

test("import errors carry the line number", () => {
  const parsed = parseImport("Назва\n\n?\nВова 5\n");
  assert.deepEqual(parsed.errors.map((error) => error.line), [3]);
  assert.equal(parsed.rows.length, 1);
  assert.deepEqual(parseImport("Назва\n165.150\n").errors, [{ line: null, message: NO_DATA_ERROR }]);
  assert.deepEqual(parseImport("﻿ \n\n").errors, [{ line: null, message: EMPTY_FILE_ERROR }]);
});

test("titles compare like callsigns", () => {
  assert.equal(sameTitle(" Північ ", "північ"), true);
  assert.equal(sameTitle("Північ", "Південь"), false);
});

const existing = [
  { id: "r1", callsign: "Вова", ids: "56", note: "" },
  { id: "r2", callsign: "?", ids: "88", note: "" },
  { id: "r3", callsign: "Лис", ids: "1", note: "старе" }
];
const incoming = parseImport("Н\nвова 56\nЛис 2 нове\n? 88\n? 94\nСова 88\nНовий 7\nНовий 8\nНовий 7").rows;

test("plan: exact duplicates are skipped, information about shared IDs is collected", () => {
  const plan = planImport(incoming, existing, "keep");
  assert.deepEqual(plan.exact.map((row) => [row.line, row.match.id ?? row.match.line]), [[2, "r1"], [4, "r2"], [9, "line:7"]]);
  assert.deepEqual(plan.shared.map((row) => row.line), [6]);
  assert.deepEqual(plan.similar.map((row) => row.line), [3, 8]);
  assert.deepEqual(plan.create.map((row) => row.callsign + " " + row.ids), ["Лис 2", "? 94", "Сова 88", "Новий 7", "Новий 8"]);
  assert.deepEqual(plan.merges, []);
});

test("plan: merge puts IDs into the existing row or into an earlier row of the file", () => {
  const plan = planImport(incoming, existing, "merge");
  assert.deepEqual(plan.merges, [{ row: existing[2], changes: { ids: "1/2", note: "старе; нове" } }]);
  assert.deepEqual(plan.create.map((row) => row.callsign + " " + row.ids), ["? 94", "Сова 88", "Новий 7/8"]);
  // The preview shows the matched row as it was before merging.
  assert.equal(plan.similar.find((row) => row.line === 8).match.ids, "7");
});

test("plan: skip leaves out rows with a known callsign; the signature reflects the target", () => {
  const plan = planImport(incoming, existing, "skip");
  assert.deepEqual(plan.create.map((row) => row.callsign + " " + row.ids), ["? 94", "Сова 88", "Новий 7"]);
  const changed = planImport(incoming, [...existing, { id: "r4", callsign: "Сова", ids: "88", note: "" }], "skip");
  assert.notEqual(planSignature(plan), planSignature(changed));
  assert.equal(planSignature(plan), planSignature(planImport(incoming, existing, "skip")));
});

test("import op: new notebook in one update, existing notebook by field paths, one import event", () => {
  const ops = createOps({ now: () => "NOW", remove: () => "REMOVE" }, { uid: "u", email: "e@x" });
  const fresh = ops.importNotebook({ newNotebook: { id: "n9", title: "Північ", freqs: "165.150" }, rows: [{ id: "r9", callsign: "Вова", ids: "5", note: "", order: 1 }] });
  assert.deepEqual(Object.keys(fresh.updates), ["notebooks.n9"]);
  assert.equal(fresh.updates["notebooks.n9"].rows.r9.callsign, "Вова");
  assert.equal(fresh.audits.length, 1);
  assert.equal(fresh.audits[0].action, "import");

  const target = { id: "n1", title: "Сокіл", freqs: "1.1", color: "def", rows: [] };
  const into = ops.importNotebook({
    target, rows: [{ id: "r5", callsign: "Лис", ids: "", note: "", order: 3 }],
    merges: [{ row: { id: "r1", ids: "56", note: "" }, changes: { ids: "56/7", note: "" } }], freqs: "2.2", skipped: 2
  });
  assert.equal(into.updates["notebooks.n1.rows.r5"].callsign, "Лис");
  assert.equal(into.updates["notebooks.n1.rows.r1.ids"], "56/7");
  assert.equal("notebooks.n1.rows.r1.note" in into.updates, false);
  assert.equal(into.updates["notebooks.n1.freqs"], "2.2");
  assert.deepEqual(into.audits[0].before, { freqs: "1.1" });
  assert.equal(into.audits[0].summary, "Імпорт у «Сокіл»: додано 1, об’єднано 1, пропущено 2");
});

test("export: personal order, ids and freqs as arrays", () => {
  const stamp = { toMillis: () => 1 };
  const model = workspaceToModel({
    version: 128,
    notebooks: {
      n1: { title: "А", freqs: "165.150/149.700", color: "red", createdAt: stamp, rows: {
        r2: { callsign: "Диба", ids: "", note: "", order: 2, createdAt: stamp },
        r1: { callsign: "Черкес", ids: "9/30/265", note: "x", order: 1, createdAt: stamp }
      } },
      n2: { title: "Б", freqs: "", color: "def", createdAt: { toMillis: () => 2 }, rows: {} }
    }
  });
  const data = buildExport(model, ["n1"], new Date("2026-12-07T10:00:00Z"));
  assert.equal(data.exportedAt, "2026-12-07T10:00:00.000Z");
  assert.equal(data.version, 128);
  assert.deepEqual(data.notebooks.map((nb) => nb.id), ["n1", "n2"]);
  assert.deepEqual(data.notebooks[0].freqs, ["165.150", "149.700"]);
  assert.deepEqual(data.notebooks[0].entries, [
    { callsign: "Черкес", ids: ["9", "30", "265"], note: "x" },
    { callsign: "Диба", ids: [], note: "" }
  ]);
  assert.equal(exportFileName(new Date(2026, 0, 5, 23, 59)), "analytic-notebooks-2026-01-05.json");
});

test("document size follows Firestore's storage rules", () => {
  assert.equal(valueSize("abc"), 4);
  assert.equal(valueSize("ї"), 3);
  assert.equal(valueSize({ a: 1 }), 2 + 8);
  assert.equal(documentSize({}), 16 + 10 + 5 + 32);
  assert.deepEqual(documentUsage(0), { bytes: 0, percent: 0, warning: false });
  assert.equal(documentUsage(100).percent, 1);
  assert.equal(documentUsage(734004).warning, true);
  assert.equal(documentUsage(700000).warning, false);
});

test("the sample import file parses without errors", () => {
  const parsed = parseImport(readFileSync(new URL("../docs/sample-import.txt", import.meta.url), "utf8"));
  assert.deepEqual(parsed.errors, []);
  assert.ok(parsed.rows.length > 0);
});
