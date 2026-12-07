// "Журнал змін" tab (PROJECT_PROMPT.md §7): read only when the tab is opened, 50 events per page,
// "Показати ще" for older ones. No listener: the journal costs reads only when someone looks at it.
import { formatDateTime } from "../format.mjs";
import { describeEvent } from "../journal.mjs";
import { displayLogin } from "../login.mjs";
import { h } from "./dom.mjs";

export function createJournalView({ store, getModel, onError }) {
  const el = {
    list: document.getElementById("journal-list"),
    empty: document.getElementById("journal-empty"),
    more: document.getElementById("journal-more"),
    refresh: document.getElementById("journal-refresh"),
    status: document.getElementById("journal-status")
  };

  let loadedVersion = null; // workspace version the first page was read at
  let cursor = null;
  let loading = false;
  let generation = 0; // a reset or a reload makes older responses stale

  function currentRows() {
    const rows = new Map();
    for (const notebook of getModel()?.notebooks ?? []) for (const row of notebook.rows) rows.set(row.id, row);
    return rows;
  }

  function changeElement(change) {
    const parts = [];
    if (change.label) parts.push(h("span", { class: "history-value-context", text: `${change.label}:` }));
    if (change.before) parts.push(h("span", { class: "history-value-old", text: change.before }));
    if (change.before && change.after) parts.push(h("span", { class: "history-change-arrow", "aria-label": "змінено на", text: "→" }));
    if (change.after) parts.push(h("span", { class: "history-value-new", text: change.after }));
    return h("span", { class: "history-change-values" }, parts);
  }

  function eventElement(view) {
    const where = view.row ? `«${view.notebook}» · ${view.row}` : `«${view.notebook}»`;
    return h("li", { class: "history-event", dataset: { kind: view.kind } },
      h("span", { class: "history-event-marker", "aria-hidden": "true" }),
      h("div", { class: "history-event-content" },
        h("div", { class: "history-description" },
          h("span", { class: "history-action", text: view.action }),
          h("span", { class: "history-value-context", text: where }),
          view.changes.map(changeElement),
          view.summary ? h("span", { class: "history-value-context", text: view.summary }) : null),
        h("div", { class: "history-event-meta" },
          h("time", { text: view.time || "час уточнюється" }),
          h("span", { text: displayLogin(view.actor) || "невідомий користувач" }))));
  }

  function setLoading(value, text = "") {
    loading = value;
    el.more.disabled = value;
    el.refresh.disabled = value;
    el.status.textContent = text;
  }

  async function loadPage({ reset }) {
    if (loading && !reset) return;
    const current = ++generation;
    if (reset) cursor = null;
    setLoading(true, "Завантаження…");
    try {
      const version = getModel()?.version ?? null;
      const page = await store.loadAuditPage(reset ? null : cursor);
      if (current !== generation) return;
      const rows = currentRows();
      const items = page.events.map((event) => eventElement(describeEvent(event, { currentRows: rows, formatTime: (value) => formatDateTime(value) })));
      if (reset) {
        el.list.replaceChildren(...items);
        loadedVersion = version;
      } else {
        el.list.append(...items);
      }
      cursor = page.next;
      el.more.hidden = !cursor;
      el.empty.hidden = el.list.children.length > 0;
      setLoading(false);
    } catch (error) {
      if (current !== generation) return;
      setLoading(false);
      onError(error, "завантажити журнал змін");
    }
  }

  el.more.addEventListener("click", () => loadPage({ reset: false }));
  el.refresh.addEventListener("click", () => loadPage({ reset: true }));

  return {
    // Called when the tab is opened: reads the first page if nothing is loaded yet or the data changed since.
    open() {
      const version = getModel()?.version ?? null;
      if (loadedVersion === null || version !== loadedVersion) loadPage({ reset: true });
    },
    reset() {
      generation++;
      loadedVersion = null;
      cursor = null;
      setLoading(false);
      el.list.replaceChildren();
      el.more.hidden = true;
      el.empty.hidden = true;
    }
  };
}
