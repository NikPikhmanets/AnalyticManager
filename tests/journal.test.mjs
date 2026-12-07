import test from "node:test";
import assert from "node:assert/strict";
import { describeEvent } from "../web/js/journal.mjs";
import { createOps } from "../web/js/ops.mjs";

const fv = { now: () => "NOW", remove: () => "REMOVE" };
const ops = createOps(fv, { uid: "u1", email: "nick@analyticmanager.local" });
const notebook = { id: "n1", title: "Сокіл", freqs: "", color: "def", rows: [] };
const row = { id: "r1", callsign: "Вова", ids: "56", note: "старий", order: 1 };
// The event as stored: ops output + the store's envelope.
const stored = (op) => ({ ...op.audits[0], occurredAt: "T", actorEmail: "nick@analyticmanager.local" });
const describe = (op, options) => describeEvent(stored(op), { formatTime: (value) => `@${value}`, ...options });

test("row update shows each changed field as before → after", () => {
  const view = describe(ops.updateRow(notebook, row, { ids: "56/7", note: "" }));
  assert.equal(view.action, "Змінено рядок");
  assert.equal(view.notebook, "Сокіл");
  assert.equal(view.time, "@T");
  assert.equal(view.actor, "nick@analyticmanager.local");
  assert.deepEqual(view.changes, [
    { label: "ID", before: "56", after: "56/7" },
    { label: "Примітка", before: "старий", after: "—" }
  ]);
  assert.equal(view.summary, "");
});

test("the row label comes from the event, or from the current row for partial updates", () => {
  const update = describe(ops.updateRow(notebook, row, { ids: "57" }), { currentRows: new Map([["r1", { callsign: "Вова Новий" }]]) });
  assert.equal(update.row, "Вова Новий");
  const renamed = describe(ops.updateRow(notebook, row, { callsign: "Володя" }));
  assert.equal(renamed.row, "Володя");
  assert.equal(describe(ops.updateRow(notebook, row, { ids: "57" })).row, "");
});

test("created, deleted, restored and moved rows", () => {
  const created = describe(ops.createRows(notebook, [row]));
  assert.equal(created.action, "Додано рядок");
  assert.deepEqual(created.changes, [{ label: "", before: "", after: "Вова · 56 · старий" }]);

  const deleted = describe(ops.deleteRow(notebook, row));
  assert.deepEqual(deleted.changes, [{ label: "", before: "Вова · 56 · старий", after: "" }]);

  assert.equal(describe(ops.restoreRow(notebook, row)).action, "Відновлено рядок");

  const moved = describe(ops.moveRow(notebook, { ...notebook, id: "n2", title: "Ціль" }, row, 5));
  assert.equal(moved.action, "Перенесено рядок");
  assert.equal(moved.notebook, "Ціль");
  assert.deepEqual(moved.changes, [{ label: "Блокнот", before: "Сокіл", after: "Ціль" }]);
});

test("notebook events", () => {
  assert.deepEqual(describe(ops.renameNotebook(notebook, "")).changes, [{ label: "Назва", before: "Сокіл", after: "без назви" }]);
  assert.deepEqual(describe(ops.setFreqs(notebook, "165.150")).changes, [{ label: "Частоти", before: "—", after: "165.150" }]);
  assert.deepEqual(describe(ops.setColor(notebook, "red")).changes, [{ label: "Колір", before: "Без кольору", after: "Червоний" }]);
  const full = { ...notebook, rows: [row] };
  assert.deepEqual(describe(ops.deleteNotebook(full)).changes, [{ label: "", before: "1 рядк.", after: "" }]);
  const restored = describe(ops.restoreNotebook(full));
  assert.equal(restored.action, "Відновлено блокнот");
  const created = describe(ops.createNotebook({ id: "n3", title: "Новий" }));
  assert.deepEqual(created.changes, []);
  assert.equal(created.summary, "Створено блокнот «Новий»");
});

test("unknown or broken events do not throw", () => {
  const view = describeEvent({ action: "import", summary: "Імпортовано 3 рядки", before: "x", after: null });
  assert.equal(view.action, "Імпорт");
  assert.equal(view.summary, "Імпортовано 3 рядки");
  assert.equal(view.notebook, "без назви");
  assert.equal(describeEvent({}).action, "");
});
