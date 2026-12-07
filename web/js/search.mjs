// Search (PROJECT_PROMPT.md §3.1.7).
// A query of digits only matches a substring of any single ID; other text matches a case-insensitive
// substring of the callsign, the note or the notebook title. Frequencies are not searched.
import { splitIds } from "./ids.mjs";

export function parseQuery(raw) {
  const text = String(raw ?? "").trim();
  if (text === "") return { kind: "none", text: "" };
  if (/^\d+$/.test(text)) return { kind: "number", text };
  return { kind: "text", text: text.toLocaleLowerCase("uk") };
}

const contains = (value, needle) => String(value ?? "").toLocaleLowerCase("uk").includes(needle);

export function rowMatches(row, query) {
  if (query.kind === "number") return splitIds(row.ids).some((id) => id.includes(query.text));
  if (query.kind === "text") return contains(row.callsign, query.text) || contains(row.note, query.text);
  return false;
}

// { visible, titleMatch, matchingRowIds }
export function matchNotebook(notebook, query) {
  if (query.kind === "none") return { visible: true, titleMatch: false, matchingRowIds: new Set() };
  const matchingRowIds = new Set(notebook.rows.filter((row) => rowMatches(row, query)).map((row) => row.id));
  const titleMatch = query.kind === "text" && contains(notebook.title, query.text);
  return { visible: titleMatch || matchingRowIds.size > 0, titleMatch, matchingRowIds };
}
