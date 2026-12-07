// JSON export (both roles) and notebook import with a preview (editor), PROJECT_PROMPT.md §8.
import { documentUsage, buildExport, exportFileName } from "../export.mjs";
import { sharedIdsMessage } from "../dedupe.mjs";
import { parseImport, planImport, planSignature, sameTitle } from "../import.mjs";
import { newId } from "../model.mjs";
import { createOps } from "../ops.mjs";
import { h, plural } from "./dom.mjs";

const SIMILAR_CHOICES = Object.freeze([
  ["merge", "Об’єднати ID у наявному рядку"],
  ["keep", "Додати окремими рядками"],
  ["skip", "Пропустити"]
]);

function usageText(model) {
  const usage = documentUsage(model?.sizeBytes ?? 0);
  return {
    text: `Використано ${usage.percent}% ліміту документа (${Math.ceil(usage.bytes / 1024)} КБ з 1024 КБ).${usage.warning ? " Документ заповнюється: варто прибрати старі блокноти." : ""}`,
    warning: usage.warning
  };
}

export function createTransferView({ store, getSession, getModel, getNotebookOrder, notify, onError }) {
  const byId = (id) => document.getElementById(id);
  const el = {
    exportButton: byId("export-button"),
    importButton: byId("import-button"),
    json: byId("json-dialog"),
    jsonOutput: byId("json-output"),
    jsonCopy: byId("json-copy"),
    jsonDownload: byId("json-download"),
    jsonClose: byId("json-close"),
    jsonUsage: byId("json-usage"),
    imp: byId("import-dialog"),
    impClose: byId("import-close"),
    impSource: byId("import-source"),
    impReview: byId("import-review"),
    impText: byId("import-text"),
    impFile: byId("import-file"),
    impFileName: byId("import-file-name"),
    impPreview: byId("import-preview"),
    impError: byId("import-source-error")
  };

  let exportData = null;
  let returnFocus = null;
  // Import preview state: parsed file and the user's choices.
  let review = null; // { parsed, targetMode: "existing"|"new", replaceFreqs, similar, notice }
  let saving = false;

  const isEditor = () => getSession()?.role === "editor";

  function openOverlay(overlay, focus) {
    returnFocus = document.activeElement;
    overlay.hidden = false;
    focus.focus();
  }

  function closeOverlay(overlay) {
    overlay.hidden = true;
    if (returnFocus?.isConnected) returnFocus.focus();
    returnFocus = null;
  }

  // ---------- Export ----------

  function openExport() {
    const model = getModel();
    if (!model) return;
    exportData = buildExport(model, getNotebookOrder());
    el.jsonOutput.textContent = JSON.stringify(exportData, null, 2);
    el.jsonCopy.textContent = "Копіювати";
    const usage = usageText(model);
    el.jsonUsage.textContent = usage.text;
    el.jsonUsage.classList.toggle("warn", usage.warning);
    openOverlay(el.json, el.jsonCopy);
  }

  function closeExport() {
    exportData = null;
    el.jsonOutput.textContent = "";
    closeOverlay(el.json);
  }

  async function copyExport() {
    try {
      await navigator.clipboard.writeText(el.jsonOutput.textContent);
      el.jsonCopy.textContent = "Скопійовано";
    } catch (error) {
      console.warn("Не вдалося скопіювати JSON", error);
      el.jsonCopy.textContent = "Виділіть текст вручну";
    }
  }

  function downloadExport() {
    const blob = new Blob([el.jsonOutput.textContent], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = h("a", { href: url, download: exportFileName(new Date()) });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  // ---------- Import: source ----------

  function showSourceError(text) {
    el.impError.textContent = text;
    el.impError.hidden = !text;
  }

  function openImport() {
    if (!isEditor()) return;
    review = null;
    el.impText.value = "";
    el.impFile.value = "";
    el.impFileName.textContent = "";
    showSourceError("");
    showStep("source");
    openOverlay(el.imp, el.impText);
  }

  function closeImport() {
    if (saving) return;
    review = null;
    el.impText.value = "";
    el.impReview.replaceChildren();
    closeOverlay(el.imp);
  }

  function showStep(step) {
    el.impSource.hidden = step !== "source";
    el.impReview.hidden = step !== "review";
  }

  async function readFile(file) {
    if (!file) return;
    try {
      // UTF-8 with or without BOM; the BOM is removed by parseImport.
      el.impText.value = new TextDecoder("utf-8").decode(await file.arrayBuffer());
      el.impFileName.textContent = file.name;
      showSourceError("");
    } catch (error) {
      console.error("Не вдалося прочитати файл", error);
      showSourceError("Не вдалося прочитати файл. Збережіть його як текст у кодуванні UTF-8.");
    }
  }

  function startReview() {
    const parsed = parseImport(el.impText.value);
    if (!parsed.title) {
      showSourceError("Вставте текст або виберіть файл.");
      return;
    }
    const existing = findExisting(parsed.title);
    review = { parsed, targetMode: existing ? "existing" : "new", replaceFreqs: false, similar: "merge", notice: "" };
    showStep("review");
    renderReview();
  }

  function findExisting(title) {
    return getModel()?.notebooks.find((notebook) => sameTitle(notebook.title, title)) ?? null;
  }

  // ---------- Import: preview ----------

  function currentPlan() {
    const existing = findExisting(review.parsed.title);
    const target = review.targetMode === "existing" ? existing : null;
    return { existing, target, plan: planImport(review.parsed.rows, target?.rows ?? [], review.similar) };
  }

  function radio(name, value, checked, text) {
    return h("label", { class: "choice" },
      h("input", { type: "radio", name, value, checked: checked || null, dataset: { choice: name } }), ` ${text}`);
  }

  function lineList(items, describe) {
    const shown = items.slice(0, 30);
    return h("ul", { class: "review-list" },
      shown.map((item) => h("li", { text: describe(item) })),
      items.length > shown.length ? h("li", { class: "muted", text: `…і ще ${items.length - shown.length}` }) : null);
  }

  const lineLabel = (line) => (line ? `рядок ${line}` : "файл");
  const rowLabel = (row) => `${row.callsign}${row.ids ? ` ${row.ids}` : ""}`;

  function renderReview() {
    const { parsed } = review;
    const { existing, target, plan } = currentPlan();
    const blocking = parsed.errors.filter((error) => error.line === null);
    const rowErrors = parsed.errors.filter((error) => error.line !== null);
    const parts = [];

    if (review.notice) parts.push(h("p", { class: "dup warn", text: review.notice }));

    parts.push(h("dl", { class: "review-summary" },
      h("dt", { text: "Назва" }), h("dd", { text: parsed.title }),
      h("dt", { text: "Частоти" }), h("dd", { text: parsed.freqs || "—" }),
      h("dt", { text: "Рядків у файлі" }), h("dd", { text: String(parsed.rows.length + rowErrors.length) })));

    if (existing) {
      parts.push(h("fieldset", { class: "review-group" },
        h("legend", { text: `Блокнот «${existing.title}» уже є (${plural(existing.rows.length, "запис", "записи", "записів")})` }),
        radio("target", "existing", review.targetMode === "existing", "Додати рядки в наявний"),
        radio("target", "new", review.targetMode === "new", "Створити новий блокнот")));
    }
    if (target && parsed.freqs && parsed.freqs !== target.freqs) {
      parts.push(h("fieldset", { class: "review-group" },
        h("legend", { text: "Частоти відрізняються" }),
        radio("freqs", "keep", !review.replaceFreqs, `Залишити наявні: ${target.freqs || "—"}`),
        radio("freqs", "replace", review.replaceFreqs, `Замінити на ${parsed.freqs}`)));
    }
    if (plan.similar.length) {
      parts.push(h("fieldset", { class: "review-group" },
        h("legend", { text: `Позивний уже є з іншими ID (${plan.similar.length})` }),
        SIMILAR_CHOICES.map(([value, text]) => radio("similar", value, review.similar === value, text)),
        lineList(plan.similar, (row) => `${lineLabel(row.line)}: ${rowLabel(row)} — уже є ${rowLabel(row.match)}`)));
    }
    if (plan.exact.length) {
      parts.push(h("section", { class: "review-group" },
        h("h3", { text: `Точні дублікати — не імпортуються (${plan.exact.length})` }),
        lineList(plan.exact, (row) => `${lineLabel(row.line)}: ${rowLabel(row)}`)));
    }
    if (plan.shared.length) {
      parts.push(h("section", { class: "review-group" },
        h("h3", { text: `ID уже використовуються (${plan.shared.length}) — лише для інформації` }),
        lineList(plan.shared, (row) => `${lineLabel(row.line)}: ${rowLabel(row)} — ${sharedIdsMessage(row.shared)}`)));
    }
    if (parsed.errors.length) {
      parts.push(h("section", { class: "review-group err" },
        h("h3", { text: blocking.length ? "Помилки" : `Помилки — ці рядки буде пропущено (${rowErrors.length})` }),
        lineList(parsed.errors, (error) => `${lineLabel(error.line)}: ${error.message}`)));
    }

    review.shown = planSignature(plan) + (target?.id ?? ""); // what the user confirms with "Імпортувати"
    const nothing = plan.create.length === 0 && plan.merges.length === 0;
    const result = target
      ? `У «${target.title}» буде додано ${plural(plan.create.length, "рядок", "рядки", "рядків")}${plan.merges.length ? `, ID об’єднано в ${plural(plan.merges.length, "рядку", "рядках", "рядках")}` : ""}.`
      : `Буде створено блокнот «${parsed.title}» з ${plural(plan.create.length, "рядком", "рядками", "рядками")}.`;
    parts.push(h("p", { class: "review-result", text: blocking.length || nothing ? "Немає рядків для імпорту." : result }));
    parts.push(h("div", { class: "tool-actions" },
      h("button", { class: "tb primary", type: "button", dataset: { review: "save" }, disabled: blocking.length || nothing || saving ? true : null, text: saving ? "Імпортуємо…" : "Імпортувати" }),
      h("button", { class: "tb", type: "button", dataset: { review: "back" }, disabled: saving || null, text: "Назад" }),
      h("button", { class: "tb", type: "button", dataset: { review: "cancel" }, disabled: saving || null, text: "Скасувати" })));
    el.impReview.replaceChildren(...parts);
  }

  function onReviewChange(event) {
    const input = event.target.closest("[data-choice]");
    if (!input || !review) return;
    if (input.dataset.choice === "target") review.targetMode = input.value;
    else if (input.dataset.choice === "freqs") review.replaceFreqs = input.value === "replace";
    else if (input.dataset.choice === "similar") review.similar = input.value;
    review.notice = "";
    renderReview();
    el.impReview.querySelector(`[data-choice="${input.dataset.choice}"][value="${input.value}"]`)?.focus();
  }

  function onReviewClick(event) {
    const button = event.target.closest("[data-review]");
    if (!button || !review) return;
    if (button.dataset.review === "back") showStep("source");
    else if (button.dataset.review === "cancel") closeImport();
    else if (button.dataset.review === "save") saveImport();
  }

  // ---------- Import: write ----------

  async function saveImport() {
    const session = getSession();
    const model = getModel();
    if (!isEditor() || saving || !model?.exists) return;
    const { parsed } = review;
    const { target, plan } = currentPlan();
    // The notebook changed after the preview was drawn: show the new preview instead of saving.
    if (planSignature(plan) + (target?.id ?? "") !== review.shown) {
      review.notice = "Блокнот щойно змінився. Перевірте попередній перегляд ще раз.";
      renderReview();
      return;
    }
    const lastOrder = target?.rows.length ? target.rows[target.rows.length - 1].order : 0;
    const rows = plan.create.map((row, index) => ({ id: newId("r"), callsign: row.callsign, ids: row.ids, note: row.note, order: lastOrder + index + 1 }));
    const skipped = plan.exact.length + (review.similar === "skip" ? plan.similar.length : 0) + parsed.errors.filter((error) => error.line !== null).length;
    const ops = createOps(store.fieldValues(), { uid: session.uid, email: session.email });
    const op = ops.importNotebook({
      target,
      newNotebook: target ? null : { id: newId("n"), title: parsed.title, freqs: parsed.freqs },
      rows,
      merges: plan.merges,
      freqs: target && review.replaceFreqs && parsed.freqs ? parsed.freqs : null,
      skipped
    });
    // Another editor may have changed the notebook since the preview: re-plan against the server copy.
    const signature = planSignature(plan);
    const similar = review.similar;
    const verify = (server) => {
      if (!target) return null;
      const current = server.byId.get(target.id);
      if (!current) return "deleted";
      return planSignature(planImport(parsed.rows, current.rows, similar)) === signature ? null : "changed";
    };
    const summary = op.audits[0].summary;

    saving = true;
    renderReview();
    try {
      const result = await store.commitChecked(op, verify);
      saving = false;
      if (result.conflict) {
        review.notice = result.conflict === "deleted"
          ? "Цей блокнот щойно видалили. Виберіть, що робити, ще раз."
          : "Блокнот щойно змінив інший редактор. Перевірте попередній перегляд ще раз.";
        if (result.conflict === "deleted") review.targetMode = "new";
        renderReview();
        return;
      }
      if (result.queued) result.queued.catch((error) => onError(error, "імпортувати блокнот"));
      closeImport();
      notify(`${summary}${result.queued ? " (офлайн, буде надіслано після з’єднання)" : ""}`);
    } catch (error) {
      saving = false;
      renderReview();
      onError(error, "імпортувати блокнот");
    }
  }

  // ---------- Wiring ----------

  el.exportButton.addEventListener("click", openExport);
  el.jsonCopy.addEventListener("click", copyExport);
  el.jsonDownload.addEventListener("click", downloadExport);
  el.jsonClose.addEventListener("click", closeExport);
  el.json.addEventListener("mousedown", (event) => { if (event.target === el.json) closeExport(); });

  el.importButton.addEventListener("click", openImport);
  el.impClose.addEventListener("click", closeImport);
  el.imp.addEventListener("mousedown", (event) => { if (event.target === el.imp) closeImport(); });
  el.impFile.addEventListener("change", () => readFile(el.impFile.files?.[0]));
  el.impPreview.addEventListener("click", startReview);
  el.impReview.addEventListener("change", onReviewChange);
  el.impReview.addEventListener("click", onReviewClick);
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!el.json.hidden) { event.preventDefault(); closeExport(); }
    else if (!el.imp.hidden) { event.preventDefault(); closeImport(); }
  });

  return {
    reset() {
      saving = false;
      if (!el.json.hidden) closeExport();
      if (!el.imp.hidden) closeImport();
    }
  };
}
