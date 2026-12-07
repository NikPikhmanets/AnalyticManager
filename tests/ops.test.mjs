import test from "node:test";
import assert from "node:assert/strict";
import { combineOps, createOps } from "../web/js/ops.mjs";

const NOW = "SERVER_TIME";
const REMOVE = "DELETE_FIELD";
const fv = { now: () => NOW, remove: () => REMOVE };
const actor = { uid: "u1", email: "nick@analyticmanager.local" };
const ops = createOps(fv, actor);

const row = { id: "r1", callsign: "Черкес", ids: "9/30", note: "", order: 1, createdAt: "T0", createdBy: "olha@analyticmanager.local" };
const notebook = { id: "n1", title: "Північ", freqs: "165.150", color: "def", createdAt: "T0", createdBy: "olha@analyticmanager.local", rows: [row] };

test("every operation writes only field paths under notebooks.*", () => {
  const all = [
    ops.createNotebook({ id: "n2", title: "Схід" }),
    ops.renameNotebook(notebook, "Північ-2"),
    ops.setFreqs(notebook, "156.820"),
    ops.setColor(notebook, "blue"),
    ops.deleteNotebook(notebook),
    ops.restoreNotebook(notebook),
    ops.createRows(notebook, [{ id: "r2", callsign: "Лис", ids: "71", note: "", order: 2 }]),
    ops.updateRow(notebook, row, { ids: "9/30/265" }),
    ops.deleteRow(notebook, row),
    ops.restoreRow(notebook, row),
    ops.setRowOrders(notebook, [{ id: "r1", order: 0.5 }]),
    ops.moveRow(notebook, { id: "n2", title: "Схід" }, row, 3)
  ];
  for (const op of all) {
    for (const path of Object.keys(op.updates)) assert.match(path, /^notebooks\.[A-Za-z0-9]+(\.|$)/, path);
  }
});

test("create notebook: full map with server timestamps and an audit event", () => {
  const op = ops.createNotebook({ id: "n2", title: "Схід" });
  assert.deepEqual(op.updates["notebooks.n2"], {
    title: "Схід", freqs: "", color: "def", createdAt: NOW, createdBy: actor.email, updatedAt: NOW, updatedBy: actor.email, rows: {}
  });
  assert.equal(op.audits[0].action, "notebook.created");
  assert.equal(op.audits[0].rowId, null);
  assert.equal(op.audits[0].fromNotebookId, null);
});

test("update row: only changed fields, before/after for the journal", () => {
  const op = ops.updateRow(notebook, row, { ids: "9/30/265", callsign: "Черкес" });
  assert.deepEqual(op.updates, {
    "notebooks.n1.rows.r1.ids": "9/30/265",
    "notebooks.n1.rows.r1.updatedAt": NOW,
    "notebooks.n1.rows.r1.updatedBy": actor.email
  });
  assert.deepEqual(op.audits[0].before, { ids: "9/30" });
  assert.deepEqual(op.audits[0].after, { ids: "9/30/265" });
  assert.equal(ops.updateRow(notebook, row, { ids: "9/30" }), null);
});

test("delete keeps the full content in the audit event; restore keeps ids and creation data", () => {
  const deleted = ops.deleteNotebook(notebook);
  assert.equal(deleted.updates["notebooks.n1"], REMOVE);
  assert.deepEqual(deleted.audits[0].before.rows.r1, { callsign: "Черкес", ids: "9/30", note: "", order: 1 });
  const restored = ops.restoreNotebook(notebook);
  assert.equal(restored.updates["notebooks.n1"].createdAt, "T0");
  assert.equal(restored.updates["notebooks.n1"].rows.r1.createdBy, "olha@analyticmanager.local");
  assert.match(restored.audits[0].summary, /Відновлено/);
  assert.equal(restored.audits[0].action, "notebook.created");
});

test("move row: one update, delete + write, row.moved with fromNotebookId", () => {
  const target = { id: "n2", title: "Схід" };
  const op = ops.moveRow(notebook, target, row, 3);
  assert.equal(op.updates["notebooks.n1.rows.r1"], REMOVE);
  assert.equal(op.updates["notebooks.n2.rows.r1"].order, 3);
  assert.equal(op.updates["notebooks.n2.rows.r1"].createdAt, "T0");
  assert.equal(op.audits[0].action, "row.moved");
  assert.equal(op.audits[0].fromNotebookId, "n1");
  assert.equal(op.audits[0].notebookId, "n2");
});

test("reordering is not journaled; combine merges", () => {
  const reorder = ops.setRowOrders(notebook, [{ id: "r1", order: 0.5 }]);
  assert.deepEqual(reorder.audits, []);
  const merged = combineOps(reorder, ops.createRows(notebook, [{ id: "r2", callsign: "Лис", ids: "", note: "", order: 2 }]), null);
  assert.equal(Object.keys(merged.updates).length, 2);
  assert.equal(merged.audits.length, 1);
});
