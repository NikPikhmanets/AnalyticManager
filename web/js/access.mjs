// Roles come from config/access (PROJECT_PROMPT.md §4). The UI only reflects the role;
// Security Rules enforce it with the same exact-match comparison on the token email.
export const ROLE_EDITOR = "editor";
export const ROLE_VIEWER = "viewer";

export const ROLE_LABELS = Object.freeze({
  [ROLE_EDITOR]: "Редактор",
  [ROLE_VIEWER]: "Лише читання"
});

const listOf = (value) => (Array.isArray(value) ? value : []);

// access: config/access data or null when the document does not exist.
// Returns "editor" | "viewer" | null. Editor wins if an address is in both lists, as in the rules.
export function roleFor(email, access) {
  if (typeof email !== "string" || email === "" || !access) return null;
  if (listOf(access.editors).includes(email)) return ROLE_EDITOR;
  if (listOf(access.viewers).includes(email)) return ROLE_VIEWER;
  return null;
}
