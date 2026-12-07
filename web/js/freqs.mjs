// Notebook frequencies (PROJECT_PROMPT.md §3.1.1). The format is provisional: keep every rule here.
// Stored as typed (trailing zeros matter: "149.700"), only outer whitespace and spaces around "/" removed.
const FREQ = /^\d{1,4}(\.\d{1,4})?$/;

export const FREQS_ERROR = "Частоти — числа на кшталт 165.150, кілька розділяються «/»: 165.150/149.700.";

// Returns { ok: true, value } or { ok: false, error }. An empty input is valid.
export function validateFreqs(input) {
  const text = String(input ?? "").trim();
  if (text === "") return { ok: true, value: "" };
  const parts = text.split("/").map((part) => part.trim());
  if (parts.some((part) => !FREQ.test(part))) return { ok: false, error: FREQS_ERROR };
  return { ok: true, value: parts.join("/") };
}

export function isFreqsLine(text) {
  const result = validateFreqs(text);
  return result.ok && result.value !== "";
}

export function splitFreqs(value) {
  return value ? String(value).split("/") : [];
}
