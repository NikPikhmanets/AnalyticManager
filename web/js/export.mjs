// JSON export (PROJECT_PROMPT.md §8.1) and the fill level of workspace/main (§5.2). Pure.
import { splitIds } from "./ids.mjs";
import { splitFreqs } from "./freqs.mjs";

// Firestore's maximum document size (1 MiB).
export const DOCUMENT_LIMIT_BYTES = 1_048_576;
export const DOCUMENT_WARNING_SHARE = 0.7;

// notebookOrder: notebook ids in the user's personal order (pinned first, then others).
export function buildExport(model, notebookOrder, exportedAt = new Date()) {
  const ordered = notebookOrder.map((id) => model.byId.get(id)).filter(Boolean);
  for (const notebook of model.notebooks) if (!ordered.includes(notebook)) ordered.push(notebook);
  return {
    exportedAt: exportedAt.toISOString(),
    schemaVersion: 1,
    version: model.version,
    notebooks: ordered.map((notebook) => ({
      id: notebook.id,
      title: notebook.title,
      freqs: splitFreqs(notebook.freqs),
      color: notebook.color,
      entries: notebook.rows
        .filter((row) => row.callsign.trim() || row.ids || row.note.trim())
        .map((row) => ({ callsign: row.callsign, ids: splitIds(row.ids), note: row.note }))
    }))
  };
}

// analytic-notebooks-YYYY-MM-DD.json by the local date.
export function exportFileName(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `analytic-notebooks-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
}

const utf8Length = (text) => new TextEncoder().encode(text).length;

// Storage size of a value by Firestore's rules: string = UTF-8 bytes + 1, number/timestamp = 8,
// boolean/null = 1, map = sum of (field name + 1 + value), array = sum of values.
export function valueSize(value) {
  if (value === null || value === undefined || typeof value === "boolean") return 1;
  if (typeof value === "string") return utf8Length(value) + 1;
  if (typeof value === "number") return 8;
  if (typeof value?.toMillis === "function" || value instanceof Date) return 8;
  if (Array.isArray(value)) return value.reduce((total, item) => total + valueSize(item), 0);
  if (typeof value === "object") {
    return Object.entries(value).reduce((total, [key, item]) => total + utf8Length(key) + 1 + valueSize(item), 0);
  }
  return 8;
}

// Size of workspace/main: document name + fields + 32 bytes of document overhead.
export function documentSize(data, path = ["workspace", "main"]) {
  const name = path.reduce((total, segment) => total + utf8Length(segment) + 1, 16);
  return name + valueSize(data ?? {}) + 32;
}

export function documentUsage(bytes) {
  const share = bytes / DOCUMENT_LIMIT_BYTES;
  return {
    bytes,
    percent: Math.max(share > 0 ? 1 : 0, Math.round(share * 100)),
    warning: share >= DOCUMENT_WARNING_SHARE
  };
}
