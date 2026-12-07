// Row fields and text-line parsing shared by paste (§3.2) and import (§8.2).
import { normalizeIds } from "./ids.mjs";

export const UNKNOWN_CALLSIGN = "?";
export const CALLSIGN_ERROR = "Введіть позивний або «?», якщо він невідомий.";
export const UNKNOWN_WITHOUT_IDS_ERROR = "Для невідомого позивного «?» потрібен хоча б один ID.";

const ID_TOKEN = /^\d+(?:\/\d+)*\/?$/;

// Validates a whole row. Returns { ok, value: {callsign, ids, note}, errors: {field: message} }.
export function validateRow({ callsign, ids, note }) {
  const errors = {};
  const cleanCallsign = String(callsign ?? "").trim();
  const idsResult = normalizeIds(ids);
  if (!cleanCallsign) errors.callsign = CALLSIGN_ERROR;
  if (!idsResult.ok) errors.ids = idsResult.error;
  else if (cleanCallsign === UNKNOWN_CALLSIGN && idsResult.value === "") errors.ids = UNKNOWN_WITHOUT_IDS_ERROR;
  const value = { callsign: cleanCallsign, ids: idsResult.ok ? idsResult.value : String(ids ?? ""), note: String(note ?? "").trim() };
  return { ok: Object.keys(errors).length === 0, value, errors };
}

const unwrapQuotes = (text) => {
  const match = /^"(.*)"$/s.exec(text) ?? /^«(.*)»$/s.exec(text);
  return match ? match[1].trim() : text;
};
const unwrapParens = (text) => {
  const match = /^\((.*)\)$/s.exec(text);
  return match ? match[1].trim() : text;
};

// "Позивний 9/30/265 примітка" → { callsign, ids, note }.
// The IDs are the first whitespace-separated word made only of digits and "/"; the callsign is
// everything before it, the note everything after it. Without such a word the whole line is the callsign.
export function parseDataLine(line) {
  const text = unwrapQuotes(String(line ?? "").trim());
  const words = text.split(/\s+/).filter(Boolean);
  const idIndex = words.findIndex((word, index) => index > 0 && ID_TOKEN.test(word));
  if (idIndex === -1) return { callsign: text, ids: "", note: "" };
  return {
    callsign: words.slice(0, idIndex).join(" "),
    ids: words[idIndex],
    note: unwrapParens(words.slice(idIndex + 1).join(" "))
  };
}

// Multi-line paste into a cell: tab-separated columns (copied from a table) or the line format above.
export function parsePastedRows(text) {
  return String(text ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+$/, ""))
    .filter((line) => line.trim() !== "")
    .map((line) => {
      if (line.includes("\t")) {
        const [callsign = "", ids = "", ...rest] = line.split("\t");
        return { callsign: callsign.trim(), ids: ids.trim(), note: rest.join(" ").trim() };
      }
      return parseDataLine(line);
    });
}
