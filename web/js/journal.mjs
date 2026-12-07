// "Журнал змін" (PROJECT_PROMPT.md §5.5, §7): audit event → what the list shows. Pure, tested in Node.
import { COLOR_NAMES } from "./model.mjs";

export const JOURNAL_PAGE_SIZE = 50;

export const ACTION_LABELS = Object.freeze({
  "notebook.created": "Створено блокнот",
  "notebook.renamed": "Перейменовано блокнот",
  "notebook.freqs": "Змінено частоти",
  "notebook.color": "Змінено колір",
  "notebook.deleted": "Видалено блокнот",
  "row.created": "Додано рядок",
  "row.updated": "Змінено рядок",
  "row.deleted": "Видалено рядок",
  "row.moved": "Перенесено рядок",
  import: "Імпорт"
});

// Restorations are written as *.created with "Відновлено" in the summary (§5.5).
const RESTORED_LABELS = Object.freeze({ "notebook.created": "Відновлено блокнот", "row.created": "Відновлено рядок" });

const FIELD_LABELS = Object.freeze({ callsign: "Позивний", ids: "ID", note: "Примітка", title: "Назва", freqs: "Частоти", color: "Колір" });
const ROW_FIELDS = ["callsign", "ids", "note"];

const isMap = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value) => (typeof value === "string" ? value : "");

export function rowText(row) {
  if (!isMap(row)) return "";
  return [text(row.callsign), text(row.ids), text(row.note)].filter(Boolean).join(" · ");
}

function colorName(color) {
  return COLOR_NAMES[color] ?? text(color);
}

function countRows(snapshot) {
  return isMap(snapshot?.rows) ? Object.keys(snapshot.rows).length : 0;
}

// changes: [{ label, before, after }] — "було → стало"; either side may be "" (shown as a single value).
function changesOf(event) {
  const before = isMap(event.before) ? event.before : {};
  const after = isMap(event.after) ? event.after : {};
  switch (event.action) {
    case "row.updated":
      return ROW_FIELDS.filter((field) => field in before || field in after)
        .map((field) => ({ label: FIELD_LABELS[field], before: text(before[field]) || "—", after: text(after[field]) || "—" }));
    case "row.created":
      return [{ label: "", before: "", after: rowText(after) }];
    case "row.deleted":
      return [{ label: "", before: rowText(before), after: "" }];
    case "row.moved":
      return [{ label: "Блокнот", before: text(before.notebookTitle) || "без назви", after: text(after.notebookTitle) || "без назви" }];
    case "notebook.renamed":
      return [{ label: FIELD_LABELS.title, before: text(before.title) || "без назви", after: text(after.title) || "без назви" }];
    case "notebook.freqs":
      return [{ label: FIELD_LABELS.freqs, before: text(before.freqs) || "—", after: text(after.freqs) || "—" }];
    case "notebook.color":
      return [{ label: FIELD_LABELS.color, before: colorName(before.color), after: colorName(after.color) }];
    case "notebook.deleted":
      return [{ label: "", before: `${countRows(before)} рядк.`, after: "" }];
    case "notebook.created":
      return isMap(after.rows) ? [{ label: "", before: "", after: `${countRows(after)} рядк.` }] : [];
    default:
      return [];
  }
}

// The row the event is about: its callsign at the time of the event when the event has it, otherwise
// the current one (row.updated keeps only the changed fields).
function rowLabelOf(event, currentRows) {
  if (!event.rowId) return "";
  const before = isMap(event.before) ? event.before : {};
  const after = isMap(event.after) ? event.after : {};
  return text(after.callsign) || text(before.callsign) || text(currentRows?.get(event.rowId)?.callsign);
}

// event: auditEvents document data (+ id). currentRows: Map rowId → row from the current workspace.
export function describeEvent(event, { currentRows = null, formatTime = (value) => String(value ?? "") } = {}) {
  const restored = text(event.summary).startsWith("Відновлено");
  const action = (restored && RESTORED_LABELS[event.action]) || ACTION_LABELS[event.action] || text(event.action);
  const changes = changesOf(event);
  return {
    id: event.id ?? "",
    time: formatTime(event.occurredAt),
    actor: text(event.actorEmail),
    action,
    kind: String(event.action ?? "").split(".")[0],
    notebook: text(event.notebookTitle) || "без назви",
    row: rowLabelOf(event, currentRows),
    changes,
    // When the structured view has nothing to show, the summary written with the event is shown instead.
    summary: changes.length ? "" : text(event.summary)
  };
}
