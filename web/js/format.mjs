// A single shared formatter: constructing Intl.DateTimeFormat for every row is relatively expensive.
const DATE_TIME_FORMAT = new Intl.DateTimeFormat("uk-UA", { dateStyle: "medium", timeStyle: "short" });

// Formats a Firestore Timestamp or Date; returns `fallback` when there is no date.
export function formatDateTime(value, fallback = "") {
  const date = value?.toDate ? value.toDate() : value instanceof Date ? value : null;
  return date ? DATE_TIME_FORMAT.format(date) : fallback;
}
