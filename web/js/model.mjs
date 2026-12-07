// workspace/main → plain view model. Fragments that are not complete notebooks or rows are skipped:
// an offline field update can land after another user deleted the notebook or row and recreate a
// partial map (Firestore field-path updates create missing parents). Complete notebooks and rows
// always have createdAt (read with serverTimestamps: "estimate", so pending writes have it too).
export const COLORS = Object.freeze(["def", "red", "orange", "yellow", "green", "teal", "blue", "purple"]);
export const COLOR_NAMES = Object.freeze({
  def: "Без кольору", red: "Червоний", orange: "Помаранчевий", yellow: "Жовтий",
  green: "Зелений", teal: "Бірюзовий", blue: "Синій", purple: "Фіолетовий"
});

const isMap = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const millis = (value) => (typeof value?.toMillis === "function" ? value.toMillis() : 0);

function toRow(id, raw) {
  if (!isMap(raw) || typeof raw.callsign !== "string" || raw.callsign === "" || !raw.createdAt) return null;
  return {
    id,
    callsign: raw.callsign,
    ids: typeof raw.ids === "string" ? raw.ids : "",
    note: typeof raw.note === "string" ? raw.note : "",
    order: typeof raw.order === "number" && Number.isFinite(raw.order) ? raw.order : 0,
    createdAt: raw.createdAt ?? null,
    createdBy: raw.createdBy ?? "",
    updatedAt: raw.updatedAt ?? null,
    updatedBy: raw.updatedBy ?? ""
  };
}

function toNotebook(id, raw) {
  if (!isMap(raw) || typeof raw.title !== "string" || !raw.createdAt || !isMap(raw.rows ?? {})) return null;
  const rows = Object.entries(raw.rows ?? {})
    .map(([rowId, row]) => toRow(rowId, row))
    .filter(Boolean)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return {
    id,
    title: raw.title,
    freqs: typeof raw.freqs === "string" ? raw.freqs : "",
    color: COLORS.includes(raw.color) ? raw.color : "def",
    createdAt: raw.createdAt ?? null,
    createdBy: raw.createdBy ?? "",
    updatedAt: raw.updatedAt ?? null,
    updatedBy: raw.updatedBy ?? "",
    rows
  };
}

// data: workspace/main document data or null when it does not exist yet.
export function workspaceToModel(data) {
  const notebooks = Object.entries(isMap(data?.notebooks) ? data.notebooks : {})
    .map(([id, raw]) => toNotebook(id, raw))
    .filter(Boolean)
    // Newest first: new notebooks without a personal position appear at the start of "Інші".
    .sort((a, b) => millis(b.createdAt) - millis(a.createdAt) || a.id.localeCompare(b.id));
  return {
    exists: Boolean(data),
    version: typeof data?.version === "number" ? data.version : 0,
    notebooks,
    byId: new Map(notebooks.map((notebook) => [notebook.id, notebook]))
  };
}

export function countRows(model) {
  return model.notebooks.reduce((total, notebook) => total + notebook.rows.length, 0);
}

// Field-path-safe IDs for notebooks ("n…") and rows ("r…"): 12 base62 characters (§5.2).
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export function newId(prefix, random = globalThis.crypto) {
  let id = prefix;
  while (id.length < prefix.length + 12) {
    // 248 = 62 * 4: skipping bytes ≥ 248 keeps the distribution uniform.
    for (const byte of random.getRandomValues(new Uint8Array(16))) {
      if (byte < 248 && id.length < prefix.length + 12) id += ALPHABET[byte % 62];
    }
  }
  return id;
}
