// "Позивні" tab: card grid (read-only previews, personal order and pins) and the notebook dialog
// where all editing happens (PROJECT_PROMPT.md §3.1, §3.2).
import {
  exactMessage, findDuplicates, mergeInto, needsDecision, sameCallsignMessage, scanDuplicates, sharedIdsMessage
} from "../dedupe.mjs";
import { documentUsage } from "../export.mjs";
import { validateFreqs } from "../freqs.mjs";
import { hasOnlyIdCharacters, IDS_ERROR } from "../ids.mjs";
import { arrangeNotebooks, EMPTY_LAYOUT, layoutFromGroups, sameLayout, togglePinned } from "../layout.mjs";
import { COLOR_NAMES, COLORS, countRows, newId, workspaceToModel } from "../model.mjs";
import { combineOps, createOps } from "../ops.mjs";
import { ordersBetween, rebalance } from "../order.mjs";
import { parsePastedRows, validateRow } from "../rows.mjs";
import { displayLogin } from "../login.mjs";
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
    dup: byId("dlg-dup"),
    hint: byId("dlg-hint"),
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
  // Duplicates (§9): the open decision/info panel and rows the user chose to keep next to a row with
  // the same callsign.
  let dupState = null; // { rowId, mode: "add"|"edit"|"move"|"scan"|"info", matches, targetId }
  const keepBoth = new Set();
  let hintState = null; // { rowId|null, field, value }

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
    // The document holds all notebooks: warn from 70% of its 1 MiB limit (§5.2).
    const usage = documentUsage(model.sizeBytes ?? 0);
    el.stats.classList.toggle("warn", usage.warning);
    if (usage.warning) el.stats.textContent += ` · Документ даних заповнено на ${usage.percent}%`;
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
    keepBoth.clear();
    hideDup();
    hideHint();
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
    keepBoth.clear();
    hideDup();
    hideHint();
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
      if (!commitRow(tr, { closing: true })) discarded++;
    }
    if (discarded) toast.show(`${plural(discarded, "рядок", "рядки", "рядків")} з помилками або дублікатами не збережено.`);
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
        h("button", { class: "ib rdup edit", type: "button", hidden: true, text: "!" }),
        h("button", { class: "ib rmove edit", type: "button", title: "Перемістити в інший блокнот", "aria-label": "Перемістити в інший блокнот", icon: "move" }),
        h("button", { class: "ib rdel edit", type: "button", title: "Видалити рядок", "aria-label": "Видалити рядок", text: "×" })));
  }

  function renderRows(notebook) {
    if (isEditor() && notebook.rows.length === 0 && drafts.size === 0) addDraft(null);
    const rows = rowsById(notebook);
    const match = matchNotebook(notebook, query);
    const list = displayList(notebook);
    // After offline edits or a race, saved rows can duplicate each other: mark them (§9).
    const issues = isEditor() ? scanDuplicates(notebook.rows) : new Map();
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
      updateRowElement(tr, rows.get(id), match, issues.get(id));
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

  function updateRowElement(tr, row, match, issue) {
    const id = tr.dataset.id;
    const editable = isEditor();
    for (const input of tr.querySelectorAll("input.cell")) {
      input.readOnly = !editable;
      if (row && !dirtyRows.has(id)) setInputValue(input, row[input.dataset.field]);
    }
    tr.classList.toggle("hit", match.matchingRowIds.has(id));
    tr.querySelector(".rmove").hidden = !row;
    const dupButton = tr.querySelector(".rdup");
    dupButton.hidden = !issue;
    tr.classList.toggle("dup-exact", Boolean(issue));
    if (issue) {
      dupButton.title = "Дублікат: такий самий рядок уже є";
      dupButton.setAttribute("aria-label", dupButton.title);
    }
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

  // ---------- Duplicates (§9) ----------

  // Rows of the notebook the candidate is compared with: saved rows and drafts already sent, except itself.
  function otherRows(notebook, id) {
    const rows = notebook.rows.filter((row) => row.id !== id);
    const present = new Set(notebook.rows.map((row) => row.id));
    for (const [draftId, draft] of drafts) {
      if (draftId !== id && draft.committed && !present.has(draftId)) rows.push({ id: draftId, callsign: draft.callsign, ids: draft.ids, note: draft.note });
    }
    return rows;
  }

  // New rows go through a transaction that re-checks duplicates on the server (race of two editors).
  // rows: [{ id, callsign, ids, note }] — drafts in this dialog.
  function addRows(notebook, rows, placement, action) {
    const { orders, reorder: placedReorder } = placement ?? placeRows(notebook, displayList(notebook), rows.map((row) => row.id));
    for (const row of rows) Object.assign(drafts.get(row.id), row, { committed: true, order: orders.get(row.id) });
    const op = combineOps(placedReorder, getOps().createRows(notebook, rows.map((row) => ({ ...row, order: orders.get(row.id) }))));
    const allowed = new Set(keepBoth);
    const verify = (server) => {
      const target = server.byId.get(notebook.id);
      if (!target) return null; // deleted meanwhile: the fragment is ignored by the model
      const existing = [...target.rows];
      for (const row of rows) {
        const matches = findDuplicates(existing.filter((other) => other.id !== row.id), row);
        if (matches.exact || (needsDecision(matches) && !allowed.has(row.id))) return { rowId: row.id };
        existing.push(row);
      }
      return null;
    };
    const revert = () => {
      for (const row of rows) {
        const draft = drafts.get(row.id);
        if (draft) draft.committed = false;
      }
    };
    const fail = (error) => { revert(); onError(error, action); };
    store.commitChecked(op, verify).then((result) => {
      if (result.queued) { result.queued.catch(fail); return; }
      if (!result.conflict) { for (const row of rows) keepBoth.delete(row.id); return; }
      revert();
      if (openId !== notebook.id) return;
      const current = currentNotebook();
      renderRows(current);
      const draft = drafts.get(result.conflict.rowId);
      if (draft) showDup({ rowId: result.conflict.rowId, mode: "add", matches: findDuplicates(otherRows(current, result.conflict.rowId), draft) });
      toast.show("Щойно інший редактор додав схожий рядок. Перевірте й підтвердіть.");
    }).catch(fail);
  }

  function changesIdentity(row, value) {
    return findDuplicates([row], value).exact === null;
  }

  // Writes a row if it changed and is valid. Returns false when the row is not saved because of an
  // error or an exact duplicate. On closing (`closing`), a row with the same callsign is kept as well.
  function commitRow(tr, { closing = false } = {}) {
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
      const matches = findDuplicates(otherRows(notebook, id), result.value);
      if (matches.exact) { showDup({ rowId: id, mode: "add", matches }); return false; }
      if (needsDecision(matches) && !keepBoth.has(id)) {
        if (!closing) { showDup({ rowId: id, mode: "add", matches }); return true; }
        keepBoth.add(id);
      }
      writeNormalized(tr, result.value);
      addRows(notebook, [{ id, ...result.value }], null, "додати рядок");
      afterSave(id, matches);
      return true;
    }

    if (!dirtyRows.has(id)) return true;
    const row = rowsById(notebook).get(id);
    if (!row) { dirtyRows.delete(id); return true; }
    const result = validateRow(values);
    markRow(tr, result.errors);
    if (!result.ok) return false;
    let matches = null;
    if (changesIdentity(row, result.value)) {
      matches = findDuplicates(otherRows(notebook, id), result.value);
      if (matches.exact) { showDup({ rowId: id, mode: "edit", matches }); return false; }
      if (needsDecision(matches) && !keepBoth.has(id) && !closing) { showDup({ rowId: id, mode: "edit", matches }); return true; }
    }
    dirtyRows.delete(id);
    keepBoth.delete(id);
    writeNormalized(tr, result.value);
    commit(getOps().updateRow(notebook, row, result.value), "зберегти рядок");
    afterSave(id, matches);
    return true;
  }

  // After a save: show the informational "same ID" note, or close a panel that was about this row.
  function afterSave(id, matches) {
    if (hintState?.rowId === id) hideHint();
    if (matches?.sharedIds.length) showDup({ rowId: id, mode: "info", matches });
    else if (dupState?.rowId === id) hideDup();
  }

  function hideDup() {
    dupState = null;
    el.dup.hidden = true;
    el.dup.replaceChildren();
    for (const tr of el.rows.querySelectorAll("tr.dup-focus")) tr.classList.remove("dup-focus");
  }

  function rowLabel(row) {
    return `«${row.callsign}»${row.ids ? ` ${row.ids}` : ""}`;
  }

  // The panel under the table: what matched, where ("Перейти") and the choices of §9.
  function showDup(state) {
    dupState = state;
    const { mode, matches } = state;
    const target = mode === "move" ? model.byId.get(state.targetId) : null;
    const where = target ? ` у блокноті «${titleOf(target)}»` : "";
    const goTo = (row) => h("button", { class: "link", type: "button", dataset: { dupAction: "go", rowId: row.id }, text: "Перейти" });
    const action = (name, text, primary = false) => h("button", { class: primary ? "tb primary" : "tb", type: "button", dataset: { dupAction: name }, text });
    const lines = [];
    let actions = [];
    let kind = "info";

    if (matches.exact) {
      kind = "error";
      lines.push(h("p", {}, `${exactMessage(matches.exact).replace(/\.$/, "")}${where}. `, goTo(matches.exact)));
      if (mode === "add") actions = [action("discard", "Не додавати")];
      else if (mode === "edit") actions = [action("revert", "Повернути як було")];
      else if (mode === "scan") actions = [action("delete", "Видалити цей рядок")];
      else if (mode === "move") actions = [action("cancel", "Скасувати")];
    } else if (matches.sameCallsign.length && mode !== "info") {
      kind = "warn";
      lines.push(h("p", {}, `${sameCallsignMessage(matches.sameCallsign).replace(/\.$/, "")}${where}. `, goTo(matches.sameCallsign[0])));
      actions = [
        action("merge", "Об’єднати ID у наявному рядку", true),
        action("keep", "Залишити обидва"),
        action("cancel", "Скасувати")
      ];
    }
    for (const shared of matches.sharedIds) lines.push(h("p", { class: "muted" }, `${sharedIdsMessage(shared)}${where}. `, goTo(shared.row)));
    if (!lines.length) { hideDup(); return; }
    if (!actions.length) actions = [action("close", "Зрозуміло")];

    el.dup.className = `dup ${kind}`;
    el.dup.replaceChildren(...lines, h("div", { class: "dup-actions" }, actions));
    el.dup.hidden = false;
    for (const tr of el.rows.querySelectorAll("tr.dup-focus")) tr.classList.remove("dup-focus");
    trOf(state.rowId)?.classList.add("dup-focus");
  }

  function goToRow(rowId) {
    const notebookId = dupState?.mode === "move" ? dupState.targetId : openId;
    if (notebookId !== openId) {
      openNotebook(notebookId);
    }
    const tr = trOf(rowId);
    if (!tr) return;
    tr.scrollIntoView({ block: "nearest" });
    tr.classList.remove("flash");
    void tr.offsetWidth; // restart the animation
    tr.classList.add("flash");
    if (isEditor()) focusCell(rowId, "callsign", true);
  }

  function revertRow(id) {
    const notebook = currentNotebook();
    const row = notebook && rowsById(notebook).get(id);
    const tr = trOf(id);
    dirtyRows.delete(id);
    keepBoth.delete(id);
    if (!row || !tr) return;
    for (const input of tr.querySelectorAll("input.cell")) input.value = row[input.dataset.field];
    markRow(tr, {});
  }

  function removeDraft(id) {
    drafts.delete(id);
    keepBoth.delete(id);
    const tr = trOf(id);
    const next = tr?.nextElementSibling;
    tr?.remove();
    showError(el.rowsError, el.rows.querySelector("input.bad")?.title ?? "");
    if (next) focusCell(next.dataset.id, "callsign");
    else el.addRow.focus();
  }

  function onDupClick(event) {
    const button = event.target.closest("[data-dup-action]");
    if (!button || !dupState) return;
    const state = dupState;
    const notebook = currentNotebook();
    const name = button.dataset.dupAction;
    if (name === "go") { goToRow(button.dataset.rowId); return; }
    hideDup();
    if (name === "close" || !notebook || !isEditor()) return;
    const id = state.rowId;
    const tr = trOf(id);

    if (state.mode === "move") {
      if (name === "keep") {
        moveRowTo(state.targetId, id, { confirmed: true });
      } else if (name === "merge") {
        mergeMovedRow(notebook, model.byId.get(state.targetId), id, state.matches.sameCallsign[0]);
      }
      return;
    }

    if (name === "discard") { removeDraft(id); return; }
    if (name === "revert") { revertRow(id); return; }
    if (name === "cancel") {
      if (drafts.get(id) && !drafts.get(id).committed) removeDraft(id);
      else revertRow(id);
      return;
    }
    if (name === "delete") { deleteRow(id); return; }
    if (name === "keep") {
      keepBoth.add(id);
      if (tr) commitRow(tr);
      return;
    }
    if (name === "merge") mergeRowInto(notebook, id, state.matches.sameCallsign[0]);
  }

  // "Об'єднати ID у наявному рядку": the existing row gets the IDs (and note), this row goes away.
  function mergeRowInto(notebook, id, existing) {
    const tr = trOf(id);
    const values = tr ? validateRow(readRow(tr)).value : rowsById(notebook).get(id);
    const target = rowsById(notebook).get(existing.id) ?? existing;
    const merged = mergeInto(target, values);
    const draft = drafts.get(id);
    const update = rowsById(notebook).has(target.id) ? getOps().updateRow(notebook, target, merged) : null;
    if (draft && !draft.committed) {
      removeDraft(id);
      commit(update, "об’єднати ID");
    } else {
      const row = rowsById(notebook).get(id);
      clearTimeout(rowTimers.get(id));
      rowTimers.delete(id);
      dirtyRows.delete(id);
      if (!row) return;
      commit(combineOps(update, getOps().deleteRow(notebook, row)), "об’єднати ID");
    }
    toast.show(`ID об’єднано в рядку «${target.callsign}»`);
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
    keepBoth.delete(id);
    if (dupState?.rowId === id) hideDup();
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
      const saved = commitRow(tr);
      // An error or a duplicate decision keeps the cursor in this row.
      if (!saved || (dupState?.rowId === id && dupState.mode !== "info")) return;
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
    // Rows without problems are added at once (one transaction); errors and duplicates stay as drafts.
    const accepted = [];
    const flagged = [];
    const invalid = [];
    for (const draftId of newIds) {
      const draft = drafts.get(draftId);
      const result = validateRow(draft);
      if (!result.ok) { invalid.push(draftId); continue; }
      Object.assign(draft, result.value);
      const matches = findDuplicates([...otherRows(notebook, draftId), ...accepted], result.value);
      if (matches.exact || needsDecision(matches)) flagged.push({ id: draftId, matches });
      else accepted.push({ id: draftId, ...result.value });
    }
    if (accepted.length) addRows(notebook, accepted, null, "вставити рядки");
    renderRows(notebook);
    for (const draftId of invalid) {
      const row = trOf(draftId);
      if (row) markRow(row, validateRow(readRow(row)).errors);
    }
    if (flagged.length) showDup({ rowId: flagged[0].id, mode: "add", matches: flagged[0].matches });
    focusCell(newIds[newIds.length - 1], "callsign", true);
    const notes = [
      invalid.length ? `${invalid.length} з помилками` : "",
      flagged.length ? `${flagged.length} схожі на наявні` : ""
    ].filter(Boolean).join(", ");
    toast.show(`Вставлено ${plural(accepted.length, "рядок", "рядки", "рядків")}${notes ? `; ${notes} — перевірте їх` : ""}`);
  }

  function onRowsClick(event) {
    const button = event.target.closest("button");
    if (!button || !isEditor()) return;
    const id = button.closest("tr").dataset.id;
    if (button.classList.contains("rdel")) deleteRow(id);
    else if (button.classList.contains("rmove")) openMoveMenu(id, button);
    else if (button.classList.contains("rdup")) {
      const notebook = currentNotebook();
      const row = notebook && rowsById(notebook).get(id);
      if (row) showDup({ rowId: id, mode: "scan", matches: findDuplicates(otherRows(notebook, id), row) });
    }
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

  // Moving checks duplicates in the target notebook (§9).
  function moveRowTo(targetId, id = menuRowId, { confirmed = false } = {}) {
    const notebook = currentNotebook();
    const target = model.byId.get(targetId);
    hideMenu();
    const row = notebook && rowsById(notebook).get(id);
    if (!row || !target) return;
    const tr = trOf(id);
    const result = validateRow(tr ? readRow(tr) : row);
    if (!result.ok) {
      if (tr) markRow(tr, result.errors);
      return;
    }
    const matches = findDuplicates(target.rows.filter((other) => other.id !== id), result.value);
    if (matches.exact || (needsDecision(matches) && !confirmed)) {
      showDup({ rowId: id, mode: "move", matches, targetId });
      return;
    }
    clearTimeout(rowTimers.get(id));
    rowTimers.delete(id);
    dirtyRows.delete(id);
    const lastOrder = target.rows.length ? target.rows[target.rows.length - 1].order : 0;
    commit(getOps().moveRow(notebook, target, { ...row, ...result.value }, lastOrder + 1), "перемістити рядок");
    const info = matches.sharedIds.map(sharedIdsMessage).join("; ");
    toast.show(`«${result.value.callsign}» перенесено в «${titleOf(target)}»${info ? `. ${info}` : ""}`);
  }

  // Merge instead of moving: the target row gets the IDs, the row leaves this notebook.
  function mergeMovedRow(notebook, target, id, existing) {
    const row = rowsById(notebook).get(id);
    const targetRow = target && rowsById(target).get(existing.id);
    if (!row || !targetRow) return;
    const tr = trOf(id);
    const values = tr ? validateRow(readRow(tr)).value : row;
    clearTimeout(rowTimers.get(id));
    rowTimers.delete(id);
    dirtyRows.delete(id);
    commit(combineOps(getOps().updateRow(target, targetRow, mergeInto(targetRow, values)), getOps().deleteRow(notebook, row)), "об’єднати ID");
    toast.show(`ID об’єднано з рядком «${targetRow.callsign}» у «${titleOf(target)}»`);
  }

  // ---------- Simultaneous edits (§9) ----------
  // Last write wins per field. When someone else changes the field I am editing, show their value and
  // who changed it; "Взяти це значення" puts it into my input.

  const FIELD_NAMES = Object.freeze({ ...FIELD_LABELS, title: "Назва", freqs: "Частоти" });

  function hideHint() {
    hintState = null;
    el.hint.hidden = true;
    el.hint.replaceChildren();
  }

  function showHint(state) {
    hintState = state;
    const where = state.rowId ? " цього рядка" : "";
    el.hint.replaceChildren(
      h("span", { text: `«${FIELD_NAMES[state.field]}»${where} щойно змінено (${displayLogin(state.author) || "інший редактор"}): ${state.value || "порожньо"}. Якщо продовжите, збережеться ваше значення. ` }),
      h("button", { class: "link", type: "button", dataset: { hintAction: "take" }, text: "Взяти це значення" }),
      h("button", { class: "ib", type: "button", dataset: { hintAction: "close" }, title: "Закрити", "aria-label": "Закрити підказку", text: "×" }));
    el.hint.hidden = false;
  }

  function noticeRemoteEdits(before, after) {
    if (!after || !isEditor()) return;
    const me = session.email;
    if (titleDirty && before.title !== after.title && after.updatedBy !== me && el.title.value.trim() !== after.title) {
      showHint({ rowId: null, field: "title", value: after.title, author: after.updatedBy });
    }
    if (freqsDirty && before.freqs !== after.freqs && after.updatedBy !== me && el.freqs.value.trim() !== after.freqs) {
      showHint({ rowId: null, field: "freqs", value: after.freqs, author: after.updatedBy });
    }
    const oldRows = rowsById(before);
    const newRows = rowsById(after);
    for (const id of dirtyRows) {
      const oldRow = oldRows.get(id);
      const newRow = newRows.get(id);
      const tr = trOf(id);
      if (!oldRow || !newRow || !tr || newRow.updatedBy === me) continue;
      for (const field of ["callsign", "ids", "note"]) {
        const input = tr.querySelector(`input[data-field="${field}"]`);
        if (oldRow[field] !== newRow[field] && input.value.trim() !== newRow[field]) {
          showHint({ rowId: id, field, value: newRow[field], author: newRow.updatedBy });
        }
      }
    }
  }

  function onHintClick(event) {
    const button = event.target.closest("[data-hint-action]");
    if (!button || !hintState) return;
    const state = hintState;
    hideHint();
    if (button.dataset.hintAction !== "take") return;
    if (state.field === "title") {
      el.title.value = state.value;
      titleDirty = false;
      clearTimeout(titleTimer);
    } else if (state.field === "freqs") {
      el.freqs.value = state.value;
      freqsDirty = false;
      el.freqs.classList.remove("bad");
      showError(el.headError, "");
    } else {
      const input = trOf(state.rowId)?.querySelector(`input[data-field="${state.field}"]`);
      if (input) input.value = state.value;
    }
  }

  // ---------- Notebook fields ----------

  function commitTitle() {
    clearTimeout(titleTimer);
    const notebook = currentNotebook();
    if (!titleDirty || !notebook) return;
    titleDirty = false;
    if (hintState?.field === "title") hideHint();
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
    if (hintState?.field === "freqs") hideHint();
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
  el.dup.addEventListener("click", onDupClick);
  el.hint.addEventListener("click", onHintClick);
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
      const previous = currentNotebook();
      model = nextModel;
      if (previous) noticeRemoteEdits(previous, currentNotebook());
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
    // Personal order for the export (§8.1): pinned first, then the others.
    notebookOrder() {
      const arrangement = allArrangement();
      return [...arrangement.pinned, ...arrangement.others];
    },
    notify(text) {
      toast.show(text);
    },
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
