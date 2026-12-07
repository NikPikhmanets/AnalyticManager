// Every change to workspace/main as field-path updates plus its audit events (PROJECT_PROMPT.md §5.2, §5.5).
// Pure: Firestore sentinels come from `fv` ({ now(), remove() }), so the result is testable in Node.
// The store adds version/updatedAt/updatedBy, meta/state and the audit envelope (occurredAt, actor).
//
// Each operation returns { updates: { "<field path>": value }, audits: [event] }.

const nbPath = (notebookId) => `notebooks.${notebookId}`;
const rowPath = (notebookId, rowId) => `notebooks.${notebookId}.rows.${rowId}`;
const rowContent = (row) => ({ callsign: row.callsign, ids: row.ids, note: row.note });
const label = (text, fallback) => (text ? `«${text}»` : fallback);

function event(action, notebook, { rowId = null, fromNotebookId = null, before = null, after = null, summary }) {
  return {
    action,
    notebookId: notebook.id,
    notebookTitle: notebook.title ?? "",
    rowId,
    fromNotebookId,
    before,
    after,
    summary: summary.slice(0, 500)
  };
}

// Stored row map (with its original timestamps when restoring).
function storedRow(row, fv, actor, keepMeta) {
  return {
    callsign: row.callsign,
    ids: row.ids,
    note: row.note,
    order: row.order,
    createdAt: keepMeta && row.createdAt ? row.createdAt : fv.now(),
    createdBy: keepMeta && row.createdBy ? row.createdBy : actor.email,
    updatedAt: fv.now(),
    updatedBy: actor.email
  };
}

function notebookSnapshot(notebook) {
  return {
    title: notebook.title,
    freqs: notebook.freqs,
    color: notebook.color,
    rows: Object.fromEntries(notebook.rows.map((row) => [row.id, { ...rowContent(row), order: row.order }]))
  };
}

export function createOps(fv, actor) {
  const touchNotebook = (notebookId) => ({
    [`${nbPath(notebookId)}.updatedAt`]: fv.now(),
    [`${nbPath(notebookId)}.updatedBy`]: actor.email
  });

  return {
    createNotebook({ id, title }) {
      const notebook = { id, title };
      return {
        updates: {
          [nbPath(id)]: {
            title, freqs: "", color: "def",
            createdAt: fv.now(), createdBy: actor.email, updatedAt: fv.now(), updatedBy: actor.email,
            rows: {}
          }
        },
        audits: [event("notebook.created", notebook, { after: { title }, summary: `Створено блокнот ${label(title, "без назви")}` })]
      };
    },

    renameNotebook(notebook, title) {
      return {
        updates: { [`${nbPath(notebook.id)}.title`]: title, ...touchNotebook(notebook.id) },
        audits: [event("notebook.renamed", { ...notebook, title }, {
          before: { title: notebook.title }, after: { title },
          summary: `Блокнот ${label(notebook.title, "без назви")} перейменовано на ${label(title, "без назви")}`
        })]
      };
    },

    setFreqs(notebook, freqs) {
      return {
        updates: { [`${nbPath(notebook.id)}.freqs`]: freqs, ...touchNotebook(notebook.id) },
        audits: [event("notebook.freqs", notebook, {
          before: { freqs: notebook.freqs }, after: { freqs },
          summary: `Частоти блокнота ${label(notebook.title, "без назви")}: ${notebook.freqs || "—"} → ${freqs || "—"}`
        })]
      };
    },

    setColor(notebook, color) {
      return {
        updates: { [`${nbPath(notebook.id)}.color`]: color, ...touchNotebook(notebook.id) },
        audits: [event("notebook.color", notebook, {
          before: { color: notebook.color }, after: { color },
          summary: `Змінено колір блокнота ${label(notebook.title, "без назви")}`
        })]
      };
    },

    deleteNotebook(notebook) {
      return {
        updates: { [nbPath(notebook.id)]: fv.remove() },
        audits: [event("notebook.deleted", notebook, {
          before: notebookSnapshot(notebook),
          summary: `Видалено блокнот ${label(notebook.title, "без назви")} (${notebook.rows.length} рядк.)`
        })]
      };
    },

    // Undo of a deletion: same IDs and creation dates (§3.2, §5.5).
    restoreNotebook(notebook) {
      return {
        updates: {
          [nbPath(notebook.id)]: {
            title: notebook.title, freqs: notebook.freqs, color: notebook.color,
            createdAt: notebook.createdAt ?? fv.now(), createdBy: notebook.createdBy || actor.email,
            updatedAt: fv.now(), updatedBy: actor.email,
            rows: Object.fromEntries(notebook.rows.map((row) => [row.id, storedRow(row, fv, actor, true)]))
          }
        },
        audits: [event("notebook.created", notebook, {
          after: notebookSnapshot(notebook),
          summary: `Відновлено блокнот ${label(notebook.title, "без назви")}`
        })]
      };
    },

    // rows: [{ id, callsign, ids, note, order }]
    createRows(notebook, rows) {
      const updates = {};
      for (const row of rows) updates[rowPath(notebook.id, row.id)] = storedRow(row, fv, actor, false);
      return {
        updates,
        audits: rows.map((row) => event("row.created", notebook, {
          rowId: row.id, after: rowContent(row),
          summary: `Додано ${label(row.callsign, "рядок")}${row.ids ? ` (${row.ids})` : ""}`
        }))
      };
    },

    // changes: subset of { callsign, ids, note } with new values.
    updateRow(notebook, row, changes) {
      const fields = Object.keys(changes).filter((field) => changes[field] !== row[field]);
      if (fields.length === 0) return null;
      const path = rowPath(notebook.id, row.id);
      const updates = { [`${path}.updatedAt`]: fv.now(), [`${path}.updatedBy`]: actor.email };
      for (const field of fields) updates[`${path}.${field}`] = changes[field];
      const before = Object.fromEntries(fields.map((field) => [field, row[field]]));
      const after = Object.fromEntries(fields.map((field) => [field, changes[field]]));
      return {
        updates,
        audits: [event("row.updated", notebook, {
          rowId: row.id, before, after,
          summary: `Змінено ${label(row.callsign, "рядок")}: ${fields.map((f) => `${before[f] || "—"} → ${after[f] || "—"}`).join("; ")}`
        })]
      };
    },

    deleteRow(notebook, row) {
      return {
        updates: { [rowPath(notebook.id, row.id)]: fv.remove() },
        audits: [event("row.deleted", notebook, {
          rowId: row.id, before: { ...rowContent(row), order: row.order },
          summary: `Видалено ${label(row.callsign, "рядок")}${row.ids ? ` (${row.ids})` : ""}`
        })]
      };
    },

    restoreRow(notebook, row) {
      return {
        updates: { [rowPath(notebook.id, row.id)]: storedRow(row, fv, actor, true) },
        audits: [event("row.created", notebook, {
          rowId: row.id, after: rowContent(row),
          summary: `Відновлено ${label(row.callsign, "рядок")}${row.ids ? ` (${row.ids})` : ""}`
        })]
      };
    },

    // Reordering inside a notebook is not journaled (§5.5). orders: [{ id, order }]
    setRowOrders(notebook, orders) {
      return {
        updates: Object.fromEntries(orders.map(({ id, order }) => [`${rowPath(notebook.id, id)}.order`, order])),
        audits: []
      };
    },

    // Import (§8.2): one notebook, one event. target is the existing notebook or null for a new one
    // ({ id, title, freqs } in `newNotebook`). rows: [{ id, callsign, ids, note, order }],
    // merges: [{ row, changes: { ids, note } }], freqs: new value for an existing notebook or null.
    importNotebook({ target, newNotebook = null, rows, merges = [], freqs = null, skipped = 0 }) {
      const notebook = target ?? { ...newNotebook, rows: [] };
      const updates = {};
      const storedRows = Object.fromEntries(rows.map((row) => [row.id, storedRow(row, fv, actor, false)]));
      if (target) {
        for (const [id, row] of Object.entries(storedRows)) updates[rowPath(target.id, id)] = row;
        for (const { row, changes } of merges) {
          const path = rowPath(target.id, row.id);
          for (const field of ["ids", "note"]) if (changes[field] !== row[field]) updates[`${path}.${field}`] = changes[field];
          updates[`${path}.updatedAt`] = fv.now();
          updates[`${path}.updatedBy`] = actor.email;
        }
        if (freqs !== null && freqs !== target.freqs) updates[`${nbPath(target.id)}.freqs`] = freqs;
        Object.assign(updates, touchNotebook(target.id));
      } else {
        updates[nbPath(newNotebook.id)] = {
          title: newNotebook.title, freqs: newNotebook.freqs, color: "def",
          createdAt: fv.now(), createdBy: actor.email, updatedAt: fv.now(), updatedBy: actor.email,
          rows: storedRows
        };
      }
      const after = { created: rows.length, merged: merges.length, skipped, freqs: freqs ?? notebook.freqs ?? "" };
      const parts = [`додано ${rows.length}`, merges.length ? `об’єднано ${merges.length}` : "", skipped ? `пропущено ${skipped}` : ""].filter(Boolean);
      return {
        updates,
        audits: [event("import", notebook, {
          before: target && freqs !== null && freqs !== target.freqs ? { freqs: target.freqs } : null,
          after,
          summary: `Імпорт ${target ? "у" : "нового блокнота"} ${label(notebook.title, "без назви")}: ${parts.join(", ")}`
        })]
      };
    },

    // One atomic update: delete in the old notebook, write in the new one (§5.2).
    moveRow(fromNotebook, toNotebook, row, order) {
      return {
        updates: {
          [rowPath(fromNotebook.id, row.id)]: fv.remove(),
          [rowPath(toNotebook.id, row.id)]: storedRow({ ...row, order }, fv, actor, true)
        },
        audits: [event("row.moved", toNotebook, {
          rowId: row.id, fromNotebookId: fromNotebook.id,
          before: { notebookId: fromNotebook.id, notebookTitle: fromNotebook.title },
          after: { notebookId: toNotebook.id, notebookTitle: toNotebook.title },
          summary: `${label(row.callsign, "Рядок")} перенесено з ${label(fromNotebook.title, "блокнота без назви")} у ${label(toNotebook.title, "блокнот без назви")}`
        })]
      };
    }
  };
}

// Merges several operations into one batch (e.g. reorder + move).
export function combineOps(...ops) {
  const present = ops.filter(Boolean);
  return {
    updates: Object.assign({}, ...present.map((op) => op.updates)),
    audits: present.flatMap((op) => op.audits)
  };
}
