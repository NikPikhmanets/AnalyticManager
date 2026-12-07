// IDs column (PROJECT_PROMPT.md §3.1.2): numeric segments separated by "/", stored as a canonical
// string "12/320/9". Spaces and empty segments are dropped, leading zeros removed ("012" → "12", "0" stays).
const SEGMENT = /^\d+$/;

export const IDS_ERROR = "ID — лише цифри, кілька ID розділяються «/», наприклад 9/30/265.";

function stripLeadingZeros(segment) {
  const stripped = segment.replace(/^0+/, "");
  return stripped === "" ? "0" : stripped;
}

// Returns { ok: true, value } or { ok: false, error }. An empty input is valid (IDs are optional).
export function normalizeIds(input) {
  const segments = String(input ?? "").split("/").map((part) => part.replace(/\s+/g, "")).filter(Boolean);
  if (segments.some((segment) => !SEGMENT.test(segment))) return { ok: false, error: IDS_ERROR };
  return { ok: true, value: segments.map(stripLeadingZeros).join("/") };
}

// Canonical string → array of ID strings.
export function splitIds(canonical) {
  return canonical ? String(canonical).split("/") : [];
}

// True while the user is typing something that can still become valid (digits, "/", spaces).
export function hasOnlyIdCharacters(input) {
  return /^[\d/\s]*$/.test(String(input ?? ""));
}
