// Notebook import (PROJECT_PROMPT.md §8.2): one text file → one notebook. Pure, tested in Node.
import { findDuplicates, mergeInto, normalizeCallsign } from "./dedupe.mjs";
import { isFreqsLine, validateFreqs } from "./freqs.mjs";
import { parseDataLine, validateRow } from "./rows.mjs";

export const NO_DATA_ERROR = "У файлі немає рядків з позивними.";
export const EMPTY_FILE_ERROR = "Файл порожній.";

const unwrapQuotes = (text) => {
  const match = /^"(.*)"$/s.exec(text) ?? /^«(.*)»$/s.exec(text);
  return match ? match[1].trim() : text;
};

// Returns { title, freqs, rows: [{ line, callsign, ids, note }], errors: [{ line, message }] }.
// `line` is the 1-based line number in the file. Rows with errors are not in `rows`.
export function parseImport(text) {
  const lines = String(text ?? "").replace(/^﻿/, "").split(/\r\n|\r|\n/);
  const result = { title: "", freqs: "", rows: [], errors: [] };
  const content = lines
    .map((raw, index) => ({ line: index + 1, text: unwrapQuotes(raw.trim()) }))
    .filter((entry) => entry.text !== "");
  if (!content.length) {
    result.errors.push({ line: null, message: EMPTY_FILE_ERROR });
    return result;
  }
  result.title = content[0].text;
  let data = content.slice(1);
  if (data.length && isFreqsLine(data[0].text)) {
    result.freqs = validateFreqs(data[0].text).value;
    data = data.slice(1);
  }
  for (const entry of data) {
    const checked = validateRow(parseDataLine(entry.text));
    if (checked.ok) result.rows.push({ line: entry.line, ...checked.value });
    else result.errors.push({ line: entry.line, message: Object.values(checked.errors).join(" ") });
  }
  if (!data.length) result.errors.push({ line: null, message: NO_DATA_ERROR });
  return result;
}

export function sameTitle(a, b) {
  return normalizeCallsign(a) === normalizeCallsign(b);
}

// What the import will do with the parsed rows against the target notebook's rows (empty for a new
// notebook), §9 per row, also between the imported rows themselves.
//   choice — what to do with rows whose callsign already exists with other IDs:
//            "merge" (IDs into the existing row), "keep" (add as a separate row) or "skip".
// Returns {
//   create:  [{ line, callsign, ids, note }]           new rows, in file order
//   merges:  [{ row, changes: { ids, note } }]         existing rows that get IDs
//   exact:   [{ line, callsign, ids, note, match }]    exact duplicates, never imported
//   similar: [{ line, callsign, ids, note, match }]    same callsign, other IDs (handled by `choice`)
//   shared:  [{ line, callsign, ids, note, shared }]   IDs used by another callsign (information)
// }
export function planImport(rows, targetRows = [], choice = "merge") {
  const plan = { create: [], merges: [], exact: [], similar: [], shared: [] };
  // Everything a later row is compared with: existing rows and rows already accepted from the file.
  const known = targetRows.map((row) => ({ ...row, existing: true }));
  const merged = new Map(); // existing row id → merged values

  for (const row of rows) {
    const current = known.map((entry) => (merged.has(entry.id) ? { ...entry, ...merged.get(entry.id) } : entry));
    const matches = findDuplicates(current, row);
    if (matches.exact) {
      plan.exact.push({ ...row, match: matches.exact });
      continue;
    }
    for (const shared of matches.sharedIds) plan.shared.push({ ...row, shared });
    if (matches.sameCallsign.length) {
      const match = matches.sameCallsign[0];
      plan.similar.push({ ...row, match: { ...match } }); // a copy: merging below changes `match`
      if (choice === "skip") continue;
      if (choice === "merge") {
        if (match.existing) {
          merged.set(match.id, mergeInto(merged.has(match.id) ? { ...match, ...merged.get(match.id) } : match, row));
        } else {
          Object.assign(match, mergeInto(match, row)); // into a row from the same file
        }
        continue;
      }
    }
    const created = { line: row.line, callsign: row.callsign, ids: row.ids, note: row.note };
    plan.create.push(created);
    known.push({ ...created, id: `line:${row.line}`, existing: false, ref: created });
  }
  // Merges into rows from the file changed the copies in `known`: copy them back.
  for (const entry of known) if (!entry.existing) Object.assign(entry.ref, { ids: entry.ids, note: entry.note });
  for (const [id, changes] of merged) {
    const row = targetRows.find((target) => target.id === id);
    if (changes.ids !== row.ids || changes.note !== row.note) plan.merges.push({ row, changes });
  }
  return plan;
}

// A short fingerprint of a plan: the transaction re-plans against the server copy of the notebook
// and stops when the result differs (another editor changed the notebook meanwhile).
export function planSignature(plan) {
  return JSON.stringify([
    plan.create.map((row) => [row.callsign, row.ids, row.note]),
    plan.merges.map(({ row, changes }) => [row.id, changes.ids, changes.note]),
    plan.exact.length, plan.similar.length
  ]);
}
