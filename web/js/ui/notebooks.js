// "Позивні" tab: card grid (read-only previews, personal order and pins) and the notebook dialog
// where all editing happens (PROJECT_PROMPT.md §3.1, §3.2).
import { validateFreqs } from "../freqs.mjs";
import { hasOnlyIdCharacters, IDS_ERROR } from "../ids.mjs";
import { arrangeNotebooks, EMPTY_LAYOUT, layoutFromGroups, sameLayout, togglePinned } from "../layout.mjs";
import { COLOR_NAMES, COLORS, countRows, newId, workspaceToModel } from "../model.mjs";
import { combineOps, createOps } from "../ops.mjs";
import { ordersBetween, rebalance } from "../order.mjs";
import { parsePastedRows, validateRow } from "../rows.mjs";
import { matchNotebook, parseQuery } from "../search.mjs";
import { h, ICONS, plural } from "./dom.mjs";
import { createToast } from "./toast.js";

const PREVIEW_ROWS = 8;
const IDLE_COMMIT_MS = 2000;
const MIN_ORDER_GAP = 1e-6;
const FIELD_LABELS = Object.freeze({ callsign: "Позивний", ids: "ID", note: "Примітка" });
const FIELD_PLACEHOLDERS = Object.freeze({ callsign: "Позивний", ids: "9/30/265", note: "Примітка" });

const isBlank = (values) => !values.callsign.trim() && !values.ids.trim() && !values.note.trim();
const titleOf = (notebook) => notebook.title || "без назви";

export function createNotebooksView({ store, onError }) {
  const byId = (id) => document.getElementById(id);
  const el = {
    search: byId("search"),
    stats: byId("stats"),
    newInput: byId("new-notebook"),
    newButton: byId("new-notebook-button"),
    gridPinned: byId("grid-pinned"),
    gridOthers: byId("grid-others"),
    labelPinned: byId("label-pinned"),
    labelOthers: byId("label-others"),
    empty: byId("notebooks-empty"),
    overlay: byId("notebook-dialog"),
    dialog: byId("notebook-dialog").querySelector(".dlg"),
    title: byId("dlg-title"),
    freqs: byId("dlg-freqs"),
    headError: byId("dlg-head-error"),
    rows: byId("dlg-rows"),
    rowsError: byId("dlg-rows-error"),
    addRow: byId("dlg-add-row"),
    count: byId("dlg-count"),
    pin: byId("dlg-pin"),
    close: byId("dlg-close"),
    color: byId("dlg-color"),
    remove: byId("dlg-delete"),
    palette: byId("dlg-palette"),
    menu: byId("move-menu")
  };
  el.color.innerHTML = ICONS.palette;
  el.remove.innerHTML = ICONS.trash;
  el.pin.innerHTML = ICONS.pin;

  const toast = createToast();

  let session = null; // { uid, email, role }
  let ops = null;
  let model = workspaceToModel(null);
  let layout = { ...EMPTY_LAYOUT };
  let localLayout = null; // set while a layout change of ours is not yet confirmed
  let query = parseQuery("");
  let openId = null;
  let pendingOpenId = null;
  let selfDeletedId = null;
  // Rows that exist only in this dialog: { anchor, callsign, ids, note, committed, order }.
  // A draft is written when it has a callsign and the user leaves the row; until the snapshot
  // brings the row back it stays here as "committed" so the row does not flicker.
  const drafts = new Map();
  const dirtyRows = new Set();
  const rowTimers = new Map();
  let titleDirty = false;
  let freqsDirty = false;
  let titleTimer = null;
  let cardSortables = [];
  let rowSortable = null;
  let draggingCards = false;
  let menuRowId = null;

  const isEditor = () => session?.role === "editor";
  const getOps = () => (ops ??= createOps(store.fieldValues(), { uid: session.uid, email: session.email }));
  const currentNotebook = () => (openId ? model.byId.get(openId) ?? null : null);
  const rowsById = (notebook) => new Map(notebook.rows.map((row) => [row.id, row]));
  const trOf = (id) => el.rows.querySelector(`tr[data-id="${CSS.escape(id)}"]`);

  function commit(op, action, onFail) {
    if (!op) return;
    store.commit(op).catch((error) => {
      onFail?.();
      onError(error, action);
    });
  }

  // ---------- Layout ----------

  function allArrangement() {
    return arrangeNotebooks(model.notebooks.map((notebook) => notebook.id), layout);
  }

  function setLocalLayout(next) {
    layout = next;
    localLayout = next;
    store.saveLayout(next);
    renderGrid();
  }

  function setLayout(remote) {
    if (localLayout) {
      if (!sameLayout(remote, localLayout)) return; // our pending change wins until it is written
      localLayout = null;
    }
    layout = remote;
    renderGrid();
  }

  function togglePin(id) {
    setLocalLayout(togglePinned(allArrangement(), id));
    if (openId === id) renderDialogHeader(currentNotebook());
  }

  // ---------- Grid ----------

  function cardElement(notebook, match, pinned) {
    const searching = query.kind !== "none";
    const matching = notebook.rows.filter((row) => match.matchingRowIds.has(row.id));
    const shown = searching && matching.length ? matching : notebook.rows;
    const preview = shown.slice(0, PREVIEW_ROWS);
    const rest = shown.length - preview.length;
    const pinLabel = pinned ? "Відкріпити" : "Закріпити";
    return h("article", {
      class: `card c-${notebook.color}`, tabindex: 0, dataset: { id: notebook.id },
      "aria-label": `Блокнот «${titleOf(notebook)}», ${plural(notebook.rows.length, "запис", "записи", "записів")}`
    },
      h("div", { class: "ch" },
        h("div", { class: "ctitle" },
          h("span", { class: notebook.title ? "ttl-text" : "ttl-text muted", text: notebook.title || "Без назви" }),
          notebook.freqs ? h("span", { class: "freqs-text", title: "Частоти", text: notebook.freqs }) : null),
        h("button", { class: `ib pin${pinned ? " on" : ""}`, type: "button", title: pinLabel, "aria-label": pinLabel, "aria-pressed": String(pinned), icon: "pin", dataset: { action: "pin" } })),
      preview.length
        ? h("table", { class: "preview" },
            h("colgroup", {}, h("col", { class: "w1" }), h("col", { class: "w2" }), h("col")),
            h("tbody", {}, preview.map((row) => h("tr", { class: match.matchingRowIds.has(row.id) ? "hit" : null },
              h("td", { text: row.callsign }),
              h("td", { class: "num", text: row.ids }),
              h("td", { text: row.note, title: row.note || null })))))
        : h("p", { class: "more-rows", text: "Порожній блокнот" }),
      rest > 0 ? h("div", { class: "more-rows", text: `ще ${rest}` }) : null,
      h("div", { class: "cf" }, h("span", { class: "cnt", text: plural(notebook.rows.length, "запис", "записи", "записів") })));
  }

  function renderGrid() {
    if (draggingCards) return; // re-rendered when the drag ends
    const arrangement = allArrangement();
    const matches = new Map(model.notebooks.map((notebook) => [notebook.id, matchNotebook(notebook, query)]));
    const pinned = arrangement.pinned.filter((id) => matches.get(id).visible);
    const others = arrangement.others.filter((id) => matches.get(id).visible);
    el.gridPinned.replaceChildren(...pinned.map((id) => cardElement(model.byId.get(id), matches.get(id), true)));
    el.gridOthers.replaceChildren(...others.map((id) => cardElement(model.byId.get(id), matches.get(id), false)));
    el.labelPinned.hidden = el.gridPinned.hidden = pinned.length === 0;
    el.labelOthers.hidden = pinned.length === 0 || others.length === 0;
    const nothing = pinned.length + others.length === 0;
    el.empty.hidden = !nothing;
    if (nothing) {
      el.empty.textContent = query.kind !== "none"
        ? `Нічого не знайдено за запитом «${el.search.value.trim()}»`
        : isEditor() ? "Блокнотів ще немає. Створіть перший у рядку вгорі." : "Блокнотів ще немає.";
    }
    el.stats.textContent = model.notebooks.length
      ? `${plural(model.notebooks.length, "блокнот", "блокноти", "блокнотів")} · ${plural(countRows(model), "позивний", "позивні", "позивних")}`
      : "";
    setupCardSorting(query.kind === "none");
  }

  function setupCardSorting(enabled) {
    for (const sortable of cardSortables) sortable.destroy();
    cardSortables = [];
    if (!enabled || !globalThis.Sortable) return;
    for (const grid of [el.gridPinned, el.gridOthers]) {
      cardSortables.push(globalThis.Sortable.create(grid, {
        group: "cards",
        animation: 160,
        filter: "button",
        preventOnFilter: false,
        onStart: () => { draggingCards = true; },
        onEnd: () => {
          draggingCards = false;
          const ids = (container) => [...container.children].map((card) => card.dataset.id);
          setLocalLayout(layoutFromGroups(ids(el.gridPinned), ids(el.gridOthers)));
        }
      }));
    }
  }

  function onGridClick(event) {
    const card = event.target.closest(".card");
    if (!card) return;
    if (event.target.closest("[data-action=pin]")) togglePin(card.dataset.id);
    else openNotebook(card.dataset.id);
  }

  function onGridKeydown(event) {
    const card = event.target.closest(".card");
    if (!card || event.target !== card || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    openNotebook(card.dataset.id);
  }

  function createNotebook() {
    if (!isEditor()) return;
    if (!model.exists) {
      onError(Object.assign(new Error("Сховище ще створюється. Повторіть за мить."), { code: "data/workspace-missing" }), "створити блокнот");
      return;
    }
    const id = newId("n");
    commit(getOps().createNotebook({ id, title: el.newInput.value.trim() }), "створити блокнот");
    el.newInput.value = "";
    if (el.search.value) {
      el.search.value = "";
      query = parseQuery("");
    }
    pendingOpenId = id;
  }

  // ---------- Dialog ----------

  function setInputValue(input, value) {
    if (input.value === value) return;
    if (document.activeElement === input) {
      const start = Math.min(input.selectionStart ?? value.length, value.length);
      const end = Math.min(input.selectionEnd ?? value.length, value.length);
      input.value = value;
      input.setSelectionRange(start, end);
    } else {
      input.value = value;
    }
  }

  function showError(element, text) {
    element.textContent = text;
    element.hidden = !text;
  }

  function openNotebook(id, { focusFirstRow = false } = {}) {
    const notebook = model.byId.get(id);
    if (!notebook) return;
    if (openId && openId !== id) closeDialog();
    openId = id;
    drafts.clear();
    dirtyRows.clear();
    titleDirty = freqsDirty = false;
    el.rows.replaceChildren();
    showError(el.headError, "");
    showError(el.rowsError, "");
    el.overlay.hidden = false;
    renderDialog();
    setupRowSorting();
    if (!isEditor()) el.close.focus();
    else if (focusFirstRow) focusCell(firstRowId(), "callsign");
    else if (!notebook.title) el.title.focus();
    else el.close.focus();
  }

  function closeDialog({ save = true } = {}) {
    if (!openId) return;
    if (save) flushDialog();
    for (const timer of rowTimers.values()) clearTimeout(timer);
    rowTimers.clear();
    clearTimeout(titleTimer);
    rowSortable?.destroy();
    rowSortable = null;
    const closedId = openId;
    openId = null;
    drafts.clear();
    dirtyRows.clear();
    el.overlay.hidden = true;
    el.palette.hidden = true;
    hideMenu();
    el.rows.replaceChildren();
    el.gridPinned.querySelector(`[data-id="${CSS.escape(closedId)}"]`)?.focus()
      ?? el.gridOthers.querySelector(`[data-id="${CSS.escape(closedId)}"]`)?.focus();
  }

  function flushDialog() {
    if (!isEditor()) return;
    commitTitle();
    if (!commitFreqs()) toast.show("Частоти не збережено: неправильний формат.");
    let discarded = 0;
    for (const tr of [...el.rows.children]) {
      if (!commitRow(tr)) discarded++;
    }
    if (discarded) toast.show(`${plural(discarded, "рядок", "рядки", "рядків")} з помилками не збережено.`);
  }

  function renderDialog() {
    const notebook = currentNotebook();
    if (!notebook) {
      const deletedByUs = openId === selfDeletedId;
      closeDialog({ save: false });
      if (!deletedByUs) toast.show("Цей блокнот щойно видалив інший користувач.");
      return;
    }
    renderDialogHeader(notebook);
    renderRows(notebook);
  }

  function renderDialogHeader(notebook) {
    const editor = isEditor();
    el.dialog.className = `dlg c-${notebook.color}`;
    el.dialog.setAttribute("aria-label", `Блокнот «${titleOf(notebook)}»`);
    el.title.readOnly = el.freqs.readOnly = !editor;
    if (!titleDirty) setInputValue(el.title, notebook.title);
    if (!freqsDirty) setInputValue(el.freqs, notebook.freqs);
    el.freqs.hidden = !editor && !notebook.freqs;
    const pinned = allArrangement().pinned.includes(notebook.id);
    const pinLabel = pinned ? "Відкріпити" : "Закріпити";
    el.pin.classList.toggle("on", pinned);
    el.pin.title = pinLabel;
    el.pin.setAttribute("aria-label", pinLabel);
    el.pin.setAttribute("aria-pressed", String(pinned));
    el.count.textContent = plural(notebook.rows.length, "запис", "записи", "записів");
    el.palette.replaceChildren(...COLORS.map((color) => h("button", {
      class: `sw c-${color}${color === notebook.color ? " on" : ""}`, type: "button",
      title: COLOR_NAMES[color], "aria-label": COLOR_NAMES[color], "aria-pressed": String(color === notebook.color), dataset: { color }
    })));
  }

  // Row ids in display order: model rows by `order`, drafts right after their anchor.
  function displayList(notebook) {
    const children = new Map();
    for (const [id, draft] of drafts) {
      const key = draft.anchor ?? "";
      if (!children.has(key)) children.set(key, []);
      children.get(key).push(id);
    }
    const result = [];
    const seen = new Set();
    const emit = (id) => {
      if (seen.has(id)) return;
      seen.add(id);
      result.push(id);
      for (const child of children.get(id) ?? []) emit(child);
    };
    for (const child of children.get("") ?? []) emit(child);
    for (const row of notebook.rows) emit(row.id);
    for (const id of drafts.keys()) emit(id); // drafts whose anchor is gone go last
    return result;
  }

  function firstRowId() {
    const notebook = currentNotebook();
    if (!notebook) return null;
    const list = displayList(notebook);
    if (list.length) return list[0];
    const id = addDraft(null);
    renderRows(notebook);
    return id;
  }

  function addDraft(anchor, values = {}) {
    const id = newId("r");
    drafts.set(id, { anchor, callsign: "", ids: "", note: "", committed: false, order: null, ...values });
    return id;
  }

  function createRowElement(id) {
    const cell = (field) => h("input", {
      class: field === "ids" ? "cell num" : "cell", type: "text", autocomplete: "off", spellcheck: "false",
      placeholder: FIELD_PLACEHOLDERS[field], "aria-label": FIELD_LABELS[field], dataset: { field }
    });
    return h("tr", { dataset: { id } },
      h("td", {}, h("span", { class: "rgrip edit", title: "Перетягнути рядок", icon: "grip" })),
      h("td", {}, cell("callsign")),
      h("td", {}, cell("ids")),
      h("td", {}, cell("note")),
      h("td", { class: "rx" },
        h("button", { class: "ib rmove edit", type: "button", title: "Перемістити в інший блокнот", "aria-label": "Перемістити в інший блокнот", icon: "move" }),
        h("button", { class: "ib rdel edit", type: "button", title: "Видалити рядок", "aria-label": "Видалити рядок", text: "×" })));
  }

  function renderRows(notebook) {
    if (isEditor() && notebook.rows.length === 0 && drafts.size === 0) addDraft(null);
    const rows = rowsById(notebook);
    const match = matchNotebook(notebook, query);
    const list = displayList(notebook);
    const existing = new Map([...el.rows.children].map((tr) => [tr.dataset.id, tr]));
    const active = document.activeElement;
    const selection = active && el.rows.contains(active) ? [active.selectionStart, active.selectionEnd] : null;
    let previous = null;
    for (const id of list) {
      let tr = existing.get(id);
      existing.delete(id);
      if (!tr) {
        tr = createRowElement(id);
        const values = rows.get(id) ?? drafts.get(id);
        for (const input of tr.querySelectorAll("input.cell")) input.value = values[input.dataset.field];
      }
      updateRowElement(tr, rows.get(id), match);
      const expected = previous ? previous.nextSibling : el.rows.firstChild;
      if (tr !== expected) el.rows.insertBefore(tr, expected);
      previous = tr;
    }
    for (const tr of existing.values()) tr.remove();
    if (selection && active.isConnected && document.activeElement !== active) {
      active.focus();
      try { active.setSelectionRange(...selection); } catch { /* not a text input */ }
    }
  }

  function updateRowElement(tr, row, match) {
    const id = tr.dataset.id;
    const editable = isEditor();
    for (const input of tr.querySelectorAll("input.cell")) {
      input.readOnly = !editable;
      if (row && !dirtyRows.has(id)) setInputValue(input, row[input.dataset.field]);
    }
    tr.classList.toggle("hit", match.matchingRowIds.has(id));
    tr.querySelector(".rmove").hidden = !row;
  }

  function readRow(tr) {
    const values = {};
    for (const input of tr.querySelectorAll("input.cell")) values[input.dataset.field] = input.value;
    return values;
  }

  function markRow(tr, errors) {
    for (const input of tr.querySelectorAll("input.cell")) {
      const error = errors[input.dataset.field];
      input.classList.toggle("bad", Boolean(error));
      input.toggleAttribute("aria-invalid", Boolean(error));
      input.title = error ?? "";
    }
    const anyBad = el.rows.querySelector("input.bad");
    showError(el.rowsError, anyBad ? anyBad.title : "");
  }

  function writeNormalized(tr, values) {
    for (const input of tr.querySelectorAll("input.cell")) {
      if (document.activeElement !== input) setInputValue(input, values[input.dataset.field]);
    }
  }

  // Orders for ids placed as one contiguous block in `list` (new rows, a pasted block or a dragged row).
  // Returns { orders: Map, reorder: op|null } — reorder is set when the gap was too small and the
  // whole notebook was renumbered.
  function placeRows(notebook, list, placedIds) {
    const placed = new Set(placedIds);
    const persisted = rowsById(notebook);
    const orderOf = (id) => persisted.get(id)?.order ?? (drafts.get(id)?.committed ? drafts.get(id).order : null);
    const first = list.indexOf(placedIds[0]);
    const last = list.indexOf(placedIds[placedIds.length - 1]);
    let before = null;
    let after = null;
    for (let i = first - 1; i >= 0; i--) {
      if (!placed.has(list[i]) && orderOf(list[i]) != null) { before = orderOf(list[i]); break; }
    }
    for (let i = last + 1; i < list.length; i++) {
      if (!placed.has(list[i]) && orderOf(list[i]) != null) { after = orderOf(list[i]); break; }
    }
    const fits = before == null || after == null || (after - before) / (placedIds.length + 1) >= MIN_ORDER_GAP;
    if (fits) {
      const values = ordersBetween(before, after, placedIds.length);
      return { orders: new Map(placedIds.map((id, i) => [id, values[i]])), reorder: null };
    }
    const sequence = list.filter((id) => placed.has(id) || orderOf(id) != null);
    const renumbered = rebalance(sequence);
    const orders = new Map(renumbered.filter(({ id }) => placed.has(id)).map(({ id, order }) => [id, order]));
    const moved = renumbered.filter(({ id }) => !placed.has(id));
    return { orders, reorder: getOps().setRowOrders(notebook, moved) };
  }

  // Writes a row if it changed and is valid. Returns false when the row has errors.
  function commitRow(tr) {
    const notebook = currentNotebook();
    if (!notebook || !isEditor()) return true;
    const id = tr.dataset.id;
    clearTimeout(rowTimers.get(id));
    rowTimers.delete(id);
    const values = readRow(tr);
    const draft = drafts.get(id);

    if (draft && !draft.committed) {
      Object.assign(draft, values);
      if (isBlank(values)) { markRow(tr, {}); return true; }
      const result = validateRow(values);
      markRow(tr, result.errors);
      if (!result.ok) return false;
      const { orders, reorder } = placeRows(notebook, displayList(notebook), [id]);
      Object.assign(draft, result.value, { committed: true, order: orders.get(id) });
      writeNormalized(tr, result.value);
      commit(combineOps(reorder, getOps().createRows(notebook, [{ id, ...result.value, order: orders.get(id) }])), "додати рядок",
        () => { draft.committed = false; });
      return true;
    }

    if (!dirtyRows.has(id)) return true;
    const row = rowsById(notebook).get(id);
    if (!row) { dirtyRows.delete(id); return true; }
    const result = validateRow(values);
    markRow(tr, result.errors);
    if (!result.ok) return false;
    dirtyRows.delete(id);
    writeNormalized(tr, result.value);
    commit(getOps().updateRow(notebook, row, result.value), "зберегти рядок");
    return true;
  }

  function focusCell(id, field, atEnd = false) {
    const input = id ? trOf(id)?.querySelector(`input[data-field="${field}"]`) : null;
    if (!input) return;
    input.focus();
    if (atEnd) input.setSelectionRange(input.value.length, input.value.length);
  }

  function deleteRow(id) {
    const notebook = currentNotebook();
    if (!notebook) return;
    clearTimeout(rowTimers.get(id));
    rowTimers.delete(id);
    dirtyRows.delete(id);
    const draft = drafts.get(id);
    if (draft && !draft.committed) {
      drafts.delete(id);
      renderRows(notebook);
      return;
    }
    const row = rowsById(notebook).get(id);
    if (!row) return;
    drafts.delete(id);
    commit(getOps().deleteRow(notebook, row), "видалити рядок");
    toast.show(`Рядок «${row.callsign}» видалено`, () => {
      const target = model.byId.get(notebook.id);
      if (!target) { toast.show("Не вдалося відновити: блокнот уже видалено."); return; }
      commit(getOps().restoreRow(target, row), "відновити рядок");
    });
  }

  function onRowsInput(event) {
    const input = event.target;
    if (!input.matches("input.cell") || !isEditor()) return;
    const tr = input.closest("tr");
    const id = tr.dataset.id;
    if (input.dataset.field === "ids") {
      const bad = !hasOnlyIdCharacters(input.value);
      input.classList.toggle("bad", bad);
      input.toggleAttribute("aria-invalid", bad);
      input.title = bad ? IDS_ERROR : "";
      showError(el.rowsError, bad ? IDS_ERROR : el.rows.querySelector("input.bad")?.title ?? "");
    }
    const draft = drafts.get(id);
    if (draft && !draft.committed) {
      draft[input.dataset.field] = input.value;
      return;
    }
    dirtyRows.add(id);
    clearTimeout(rowTimers.get(id));
    rowTimers.set(id, setTimeout(() => { const row = trOf(id); if (row) commitRow(row); }, IDLE_COMMIT_MS));
  }

  function onRowsFocusout(event) {
    const input = event.target;
    if (!input.matches?.("input.cell") || !isEditor() || !openId) return;
    const tr = input.closest("tr");
    const leavingRow = !event.relatedTarget || !tr.contains(event.relatedTarget);
    const draft = drafts.get(tr.dataset.id);
    if (draft && !draft.committed) {
      if (leavingRow) commitRow(tr);
    } else if (dirtyRows.has(tr.dataset.id)) {
      commitRow(tr);
    }
  }

  function onRowsKeydown(event) {
    const input = event.target;
    if (!input.matches("input.cell") || !isEditor()) return;
    const tr = input.closest("tr");
    const id = tr.dataset.id;
    const field = input.dataset.field;
    if (event.key === "Enter") {
      event.preventDefault();
      commitRow(tr);
      const draftId = addDraft(id);
      renderRows(currentNotebook());
      focusCell(draftId, "callsign");
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const target = event.key === "ArrowDown" ? tr.nextElementSibling : tr.previousElementSibling;
      if (!target) return;
      event.preventDefault();
      focusCell(target.dataset.id, field);
    } else if (event.key === "Backspace" && !event.repeat && input.value === "" && isBlank(readRow(tr))) {
      // Only a separate key press deletes a row; holding Backspace never reaches the row above (§3.2).
      event.preventDefault();
      const next = tr.nextElementSibling;
      deleteRow(id);
      if (next?.isConnected) focusCell(next.dataset.id, field);
      else el.addRow.focus();
    }
  }

  function onRowsPaste(event) {
    const input = event.target;
    if (!input.matches("input.cell") || !isEditor()) return;
    const text = event.clipboardData?.getData("text") ?? "";
    if (!/[\n\t]/.test(text)) return;
    event.preventDefault();
    const parsed = parsePastedRows(text);
    if (!parsed.length) return;
    const notebook = currentNotebook();
    const tr = input.closest("tr");
    const id = tr.dataset.id;
    const current = drafts.get(id);
    let anchor = id;
    if (current && !current.committed && isBlank(readRow(tr))) {
      anchor = current.anchor;
      drafts.delete(id);
      tr.remove();
    } else {
      commitRow(tr);
    }
    const newIds = parsed.map((values) => {
      const draftId = addDraft(anchor, values);
      anchor = draftId;
      return draftId;
    });
    const valid = [];
    for (const draftId of newIds) {
      const result = validateRow(drafts.get(draftId));
      if (result.ok) valid.push({ id: draftId, ...result.value });
    }
    if (valid.length) {
      const { orders, reorder } = placeRows(notebook, displayList(notebook), newIds);
      for (const row of valid) Object.assign(drafts.get(row.id), row, { committed: true, order: orders.get(row.id) });
      commit(combineOps(reorder, getOps().createRows(notebook, valid.map((row) => ({ ...row, order: orders.get(row.id) })))), "вставити рядки",
        () => { for (const row of valid) { const draft = drafts.get(row.id); if (draft) draft.committed = false; } });
    }
    renderRows(notebook);
    const invalid = newIds.filter((draftId) => !valid.some((row) => row.id === draftId));
    for (const draftId of invalid) {
      const row = trOf(draftId);
      if (row) markRow(row, validateRow(readRow(row)).errors);
    }
    focusCell(newIds[newIds.length - 1], "callsign", true);
    toast.show(`Вставлено ${plural(valid.length, "рядок", "рядки", "рядків")}${invalid.length ? `; ${invalid.length} з помилками — виправте їх` : ""}`);
  }

  function onRowsClick(event) {
    const button = event.target.closest("button");
    if (!button || !isEditor()) return;
    const id = button.closest("tr").dataset.id;
    if (button.classList.contains("rdel")) deleteRow(id);
    else if (button.classList.contains("rmove")) openMoveMenu(id, button);
  }

  function setupRowSorting() {
    rowSortable?.destroy();
    rowSortable = null;
    if (!isEditor() || !globalThis.Sortable) return;
    rowSortable = globalThis.Sortable.create(el.rows, {
      handle: ".rgrip",
      animation: 140,
      onEnd: (event) => {
        const notebook = currentNotebook();
        if (!notebook || event.oldIndex === event.newIndex) return;
        const id = event.item.dataset.id;
        const list = [...el.rows.children].map((tr) => tr.dataset.id);
        const draft = drafts.get(id);
        if (draft && !draft.committed) {
          draft.anchor = list[list.indexOf(id) - 1] ?? null;
          renderRows(notebook);
          return;
        }
        if (!rowsById(notebook).has(id)) return;
        const { orders, reorder } = placeRows(notebook, list, [id]);
        commit(combineOps(reorder, getOps().setRowOrders(notebook, [{ id, order: orders.get(id) }])), "змінити порядок рядків",
          () => renderRows(currentNotebook() ?? notebook));
      }
    });
  }

  // ---------- Move to another notebook ----------

  function hideMenu() {
    el.menu.hidden = true;
    menuRowId = null;
  }

  function openMoveMenu(id, button) {
    const notebook = currentNotebook();
    const arrangement = allArrangement();
    const targets = [...arrangement.pinned, ...arrangement.others].filter((targetId) => targetId !== notebook.id).map((targetId) => model.byId.get(targetId));
    el.menu.replaceChildren(
      h("p", { text: targets.length ? "Перемістити в блокнот" : "Інших блокнотів немає" }),
      ...targets.map((target) => h("button", { type: "button", role: "menuitem", dataset: { target: target.id }, text: target.title || "Без назви" })));
    const rect = button.getBoundingClientRect();
    el.menu.hidden = false;
    el.menu.style.top = `${Math.max(8, Math.min(rect.bottom + 4, innerHeight - el.menu.offsetHeight - 8))}px`;
    el.menu.style.left = `${Math.max(8, rect.right - el.menu.offsetWidth)}px`;
    menuRowId = id;
    el.menu.querySelector("button")?.focus();
  }

  function moveRowTo(targetId) {
    const notebook = currentNotebook();
    const target = model.byId.get(targetId);
    const id = menuRowId;
    hideMenu();
    const row = notebook && rowsById(notebook).get(id);
    if (!row || !target) return;
    const tr = trOf(id);
    const result = validateRow(tr ? readRow(tr) : row);
    if (!result.ok) {
      if (tr) markRow(tr, result.errors);
      return;
    }
    clearTimeout(rowTimers.get(id));
    rowTimers.delete(id);
    dirtyRows.delete(id);
    const lastOrder = target.rows.length ? target.rows[target.rows.length - 1].order : 0;
    commit(getOps().moveRow(notebook, target, { ...row, ...result.value }, lastOrder + 1), "перемістити рядок");
    toast.show(`«${result.value.callsign}» перенесено в «${titleOf(target)}»`);
  }

  // ---------- Notebook fields ----------

  function commitTitle() {
    clearTimeout(titleTimer);
    const notebook = currentNotebook();
    if (!titleDirty || !notebook) return;
    titleDirty = false;
    const title = el.title.value.trim();
    if (title !== notebook.title) commit(getOps().renameNotebook(notebook, title), "перейменувати блокнот");
  }

  // Returns false when the frequencies are invalid (nothing is written then).
  function commitFreqs() {
    const notebook = currentNotebook();
    if (!freqsDirty || !notebook) return true;
    const result = validateFreqs(el.freqs.value);
    el.freqs.classList.toggle("bad", !result.ok);
    showError(el.headError, result.ok ? "" : result.error);
    if (!result.ok) return false;
    freqsDirty = false;
    if (document.activeElement !== el.freqs) el.freqs.value = result.value;
    if (result.value !== notebook.freqs) commit(getOps().setFreqs(notebook, result.value), "змінити частоти");
    return true;
  }

  function deleteNotebook() {
    const notebook = currentNotebook();
    if (!notebook) return;
    selfDeletedId = notebook.id;
    commit(getOps().deleteNotebook(notebook), "видалити блокнот");
    closeDialog({ save: false });
    toast.show(`Блокнот «${titleOf(notebook)}» видалено`, () => commit(getOps().restoreNotebook(notebook), "відновити блокнот"));
  }

  // ---------- Wiring ----------

  el.search.addEventListener("input", () => {
    query = parseQuery(el.search.value);
    renderGrid();
    const notebook = currentNotebook();
    if (notebook) renderRows(notebook);
  });
  el.newInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); createNotebook(); }
  });
  el.newButton.addEventListener("click", createNotebook);
  for (const grid of [el.gridPinned, el.gridOthers]) {
    grid.addEventListener("click", onGridClick);
    grid.addEventListener("keydown", onGridKeydown);
  }

  el.rows.addEventListener("input", onRowsInput);
  el.rows.addEventListener("focusout", onRowsFocusout);
  el.rows.addEventListener("keydown", onRowsKeydown);
  el.rows.addEventListener("paste", onRowsPaste);
  el.rows.addEventListener("click", onRowsClick);

  el.title.addEventListener("input", () => {
    if (!isEditor()) return;
    titleDirty = true;
    clearTimeout(titleTimer);
    titleTimer = setTimeout(commitTitle, IDLE_COMMIT_MS);
  });
  el.title.addEventListener("blur", commitTitle);
  el.title.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !isEditor()) return;
    event.preventDefault();
    commitTitle();
    focusCell(firstRowId(), "callsign");
  });
  el.freqs.addEventListener("input", () => {
    if (!isEditor()) return;
    freqsDirty = true;
    const ok = validateFreqs(el.freqs.value).ok;
    el.freqs.classList.toggle("bad", !ok);
    if (ok) showError(el.headError, "");
  });
  el.freqs.addEventListener("blur", commitFreqs);
  el.freqs.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); commitFreqs(); }
  });

  el.addRow.addEventListener("click", () => {
    const notebook = currentNotebook();
    if (!notebook || !isEditor()) return;
    const list = displayList(notebook);
    const id = addDraft(list[list.length - 1] ?? null);
    renderRows(notebook);
    focusCell(id, "callsign");
  });
  el.pin.addEventListener("click", () => openId && togglePin(openId));
  el.close.addEventListener("click", () => closeDialog());
  el.color.addEventListener("click", () => {
    el.palette.hidden = !el.palette.hidden;
    el.color.setAttribute("aria-expanded", String(!el.palette.hidden));
  });
  el.palette.addEventListener("click", (event) => {
    const button = event.target.closest("[data-color]");
    const notebook = currentNotebook();
    if (!button || !notebook || !isEditor()) return;
    el.palette.hidden = true;
    if (button.dataset.color !== notebook.color) commit(getOps().setColor(notebook, button.dataset.color), "змінити колір");
  });
  el.remove.addEventListener("click", deleteNotebook);
  el.overlay.addEventListener("mousedown", (event) => {
    if (event.target === el.overlay) closeDialog();
  });
  el.menu.addEventListener("click", (event) => {
    const button = event.target.closest("[data-target]");
    if (button) moveRowTo(button.dataset.target);
  });
  document.addEventListener("mousedown", (event) => {
    if (!el.menu.hidden && !el.menu.contains(event.target) && !event.target.closest(".rmove")) hideMenu();
    if (!el.palette.hidden && !el.palette.contains(event.target) && event.target !== el.color && !el.color.contains(event.target)) el.palette.hidden = true;
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!el.menu.hidden) { hideMenu(); return; }
    if (!el.palette.hidden) { el.palette.hidden = true; return; }
    if (openId) { event.preventDefault(); closeDialog(); }
  });

  // ---------- Public ----------

  return {
    start(nextSession) {
      session = nextSession;
      ops = null;
      renderGrid();
    },
    setModel(nextModel) {
      model = nextModel;
      const notebook = currentNotebook();
      if (notebook) {
        const present = rowsById(notebook);
        for (const [id, draft] of drafts) if (draft.committed && present.has(id)) drafts.delete(id);
      }
      renderGrid();
      if (pendingOpenId && model.byId.has(pendingOpenId)) {
        const id = pendingOpenId;
        pendingOpenId = null;
        openNotebook(id, { focusFirstRow: true });
      } else if (openId) {
        renderDialog();
      }
    },
    setLayout,
    // Removes every trace of the previous user's data from the DOM and memory.
    reset() {
      closeDialog({ save: false });
      toast.hide();
      session = null;
      ops = null;
      model = workspaceToModel(null);
      layout = { ...EMPTY_LAYOUT };
      localLayout = null;
      query = parseQuery("");
      pendingOpenId = null;
      selfDeletedId = null;
      el.search.value = "";
      el.newInput.value = "";
      for (const sortable of cardSortables) sortable.destroy();
      cardSortables = [];
      el.gridPinned.replaceChildren();
      el.gridOthers.replaceChildren();
      el.stats.textContent = "";
      el.empty.hidden = true;
    },
    flush() {
      if (openId) flushDialog();
    }
  };
}
