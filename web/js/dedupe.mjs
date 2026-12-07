// Duplicates inside one notebook (PROJECT_PROMPT.md §9). Pure: rows are { id, callsign, ids, note }
// with already validated values (canonical IDs "9/30/265").
import { splitIds } from "./ids.mjs";
import { UNKNOWN_CALLSIGN } from "./rows.mjs";

// Latin look-alikes of Cyrillic letters (after lower-casing).
const LOOKALIKES = Object.freeze({
  a: "а", e: "е", o: "о", p: "р", c: "с", x: "х", i: "і", k: "к", m: "м", t: "т", h: "н", b: "в",
  "ё": "е", "ы": "и"
});

export function normalizeCallsign(callsign) {
  return String(callsign ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[aeopcxikmthbёы]/g, (letter) => LOOKALIKES[letter]);
}

const isUnknown = (callsign) => String(callsign ?? "").trim() === UNKNOWN_CALLSIGN;
const idSet = (ids) => new Set(splitIds(ids));

function sameSet(a, b) {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}

// Matches of `candidate` among `rows` (rows must not contain the candidate itself).
// Returns { exact: row|null, sameCallsign: [row], sharedIds: [{ row, ids: [id] }] }:
//   exact        — same callsign and the same set of IDs (an error);
//   sameCallsign — same callsign, other IDs (a warning; never for "?");
//   sharedIds    — another row (another callsign, or another "?") has some of the same IDs (info).
export function findDuplicates(rows, candidate) {
  const name = normalizeCallsign(candidate.callsign);
  const ids = idSet(candidate.ids);
  const unknown = isUnknown(candidate.callsign);
  const result = { exact: null, sameCallsign: [], sharedIds: [] };
  for (const row of rows) {
    const rowIds = idSet(row.ids);
    const sameName = normalizeCallsign(row.callsign) === name;
    if (sameName && sameSet(rowIds, ids)) {
      result.exact ??= row;
      continue;
    }
    if (sameName && !unknown) {
      result.sameCallsign.push(row);
      continue;
    }
    const shared = [...ids].filter((id) => rowIds.has(id));
    if (shared.length) result.sharedIds.push({ row, ids: shared });
  }
  return result;
}

export const needsDecision = (matches) => !matches.exact && matches.sameCallsign.length > 0;

const quoted = (row) => `«${row.callsign}»${row.ids ? ` ${row.ids}` : ""}`;
const idWord = (ids) => `ID ${ids.join(", ")}`;

export function exactMessage(row) {
  return `Такий рядок уже є: ${quoted(row)}.`;
}

export function sameCallsignMessage(rows) {
  return `«${rows[0].callsign}» уже є з іншими ID: ${rows.map((row) => row.ids || "без ID").join("; ")}.`;
}

// Informational texts for IDs used by other rows (§9, type 3).
export function sharedIdsMessage({ row, ids }) {
  if (isUnknown(row.callsign)) return `${idWord(ids)} вже є під невідомим позивним (?)`;
  return `${idWord(ids)} ${ids.length > 1 ? "вже належать" : "вже належить"} ${row.callsign}`;
}

// "Об'єднати ID у наявному рядку": IDs of the existing row first, then the new ones; a note that the
// existing row does not have yet is appended.
export function mergeInto(existing, incoming) {
  const ids = [...splitIds(existing.ids)];
  for (const id of splitIds(incoming.ids)) if (!ids.includes(id)) ids.push(id);
  const notes = [existing.note, incoming.note].map((note) => (note ?? "").trim()).filter(Boolean);
  const note = notes.length === 2 && notes[0] === notes[1] ? notes[0] : notes.join("; ");
  return { ids: ids.join("/"), note };
}

// Saved rows that duplicate another row exactly — possible after offline edits or a race (§9).
// Rows with the same callsign and other IDs are a normal case and are not reported.
// Returns Map rowId → id of the other row.
export function scanDuplicates(rows) {
  const seen = new Map();
  const issues = new Map();
  for (const row of rows) {
    const key = `${normalizeCallsign(row.callsign)}|${[...idSet(row.ids)].sort().join("/")}`;
    const first = seen.get(key);
    if (first) {
      issues.set(row.id, first.id);
      if (!issues.has(first.id)) issues.set(first.id, row.id);
    } else {
      seen.set(key, row);
    }
  }
  return issues;
}
