import { formatDateTime } from "./format.mjs";
import { displayLogin } from "./login.mjs";
import { indexLinks } from "./view-model.mjs";

const loadingView = document.querySelector("#loading-view");
const loginView = document.querySelector("#login-view");
const appView = document.querySelector("#app-view");
const errorView = document.querySelector("#error-view");
const configurationView = document.querySelector("#configuration-view");
const views = [loadingView, loginView, appView, errorView, configurationView];

function showOnly(viewToShow) {
  for (const view of views) view.hidden = view !== viewToShow;
}

export function showLoading() { showOnly(loadingView); }
export function showLogin() { showOnly(loginView); }

export function showApplication(user) {
  showOnly(appView);
  const name = displayLogin(user.email) || "Користувач";
  document.querySelector("#sidebar-user-label").textContent = name;
  document.querySelector("#topbar-user-label").textContent = name;
  const initials = name.split("@")[0].split(/[._-]/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "АМ";
  document.querySelector("#sidebar-avatar").textContent = initials;
}

export function showConfigurationError(message) {
  showOnly(configurationView);
  document.querySelector("#configuration-error").textContent = message;
}

export function showAuthStateError(message) {
  showOnly(errorView);
  document.querySelector("#fatal-error").textContent = message;
}

export function showLoginError(message) {
  const error = document.querySelector("#login-error");
  error.textContent = message;
  error.hidden = false;
}

export function clearLoginError() {
  const error = document.querySelector("#login-error");
  error.textContent = "";
  error.hidden = true;
}

export function showApplicationError(message) {
  const error = document.querySelector("#app-error");
  error.textContent = message;
  error.hidden = false;
}

export function setWorkspaceStatus(message, kind = "") {
  const status = document.querySelector("#workspace-status");
  status.textContent = message;
  status.className = `message workspace-status ${kind}`.trim();
  status.hidden = !message;
}

function emptyRow(message) {
  const row = document.createElement("li");
  row.className = "empty-state";
  row.textContent = message;
  return row;
}

export function renderResults(results, mode, query, selected = null, links = [], identifiers = [], emptyMessage = "") {
  const list = document.querySelector("#results-list");
  const title = document.querySelector("#results-title");
  const summary = document.querySelector("#results-summary");
  list.replaceChildren();
  title.textContent = mode === "alias" ? "Псевдоніми" : "ID";
  const linkIndex = indexLinks(links);

  if (!results.length) {
    summary.textContent = "";
    list.append(emptyRow(emptyMessage || (query.trim() ? "За запитом нічого не знайдено." : "Даних поки немає.")));
    return;
  }

  if (mode === "alias") {
    const aliasCount = results.reduce((count, group) => count + group.aliases.length, 0);
    summary.textContent = `${aliasCount} псевдонімів · ${results.length} підрозділів`;
    const groupsById = new Map(results.map((group) => [group.id, group]));
    const identifiersById = new Map(identifiers.map((identifier) => [identifier.id, identifier]));
    for (const group of results) {
      const groupRow = document.createElement("li");
      groupRow.className = "result-group";
      const heading = document.createElement("div");
      heading.className = "result-group-heading";
      const groupName = document.createElement("strong");
      groupName.textContent = group.name;
      const count = document.createElement("span");
      count.className = "group-alias-count";
      count.textContent = `${group.aliases.length}`;
      heading.append(groupName, count);
      const aliases = document.createElement("ul");
      aliases.className = "result-list";
      for (const alias of group.aliases) {
        const allLinkedIds = linkIndex.forAlias(alias.id)
          .map((link) => identifiersById.get(link.identifierId))
          .filter(Boolean);
        aliases.append(makeAliasRow({ ...alias, identifiers: allLinkedIds }, groupsById.get(alias.groupId)?.name ?? group.name, selected, linkIndex));
      }
      groupRow.append(heading, aliases);
      list.append(groupRow);
    }
    return;
  }

  summary.textContent = `${results.length} ID зі зв’язками`;
  for (const identifier of results) list.append(makeIdentifierRow(identifier, selected, linkIndex));
}

function makeAliasRow(alias, groupName, selected, linkIndex) {
  const row = document.createElement("li");
  row.className = `record-row alias-row${selected?.kind === "alias" && selected.id === alias.id ? " selected" : ""}`;
  const main = document.createElement("button");
  main.type = "button";
  main.className = "record-select alias-select";
  main.dataset.selectKind = "alias";
  main.dataset.selectId = alias.id;
  main.setAttribute("aria-pressed", String(selected?.kind === "alias" && selected.id === alias.id));
  const name = document.createElement("span");
  name.className = "record-name";
  name.textContent = alias.name;
  setCreatedTooltip(name, alias);
  main.append(name);

  const ids = document.createElement("div");
  ids.className = "inline-ids";
  if (!alias.identifiers.length) {
    const empty = document.createElement("span");
    empty.className = "muted inline-empty";
    empty.textContent = "ID не пов’язані";
    ids.append(empty);
  } else {
    for (const identifier of alias.identifiers) ids.append(makeIdChip(identifier));
  }

  const visibleIdentifierIds = new Set(alias.identifiers.map((identifier) => identifier.id));
  const menu = makeAliasMenu(alias, linkIndex.forAlias(alias.id).filter((link) => visibleIdentifierIds.has(link.identifierId)));
  const actions = document.createElement("div");
  actions.className = "row-actions";
  actions.append(makeAddIdentifierButton(alias), menu);
  row.append(main, ids, actions);
  return row;
}

// Clicking an ID copies its value; the alias name never copies.
function makeIdChip(identifier) {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "id-chip";
  chip.dataset.copyValue = identifier.value;
  const text = document.createElement("code");
  text.textContent = identifier.value;
  chip.append(text);
  setCreatedTooltip(chip, identifier);
  chip.setAttribute("aria-label", `Копіювати ID ${identifier.value}. ${createdText(identifier)}`);
  return chip;
}

function makeIdentifierRow(identifier, selected, linkIndex) {
  const row = document.createElement("li");
  const isSelected = selected?.kind === "identifier" && selected.id === identifier.id;
  row.className = `record-row identifier-row${isSelected ? " selected" : ""}`;
  // The ID text copies its value and also selects the row (the selected ID is the "+ Додати" target).
  const main = document.createElement("button");
  main.type = "button";
  main.className = "record-select identifier-select";
  main.dataset.copyValue = identifier.value;
  main.dataset.selectKind = "identifier";
  main.dataset.selectId = identifier.id;
  main.setAttribute("aria-pressed", String(isSelected));
  main.setAttribute("aria-label", `Копіювати ID ${identifier.value}. ${createdText(identifier)}`);
  const idValue = document.createElement("span");
  idValue.className = "record-name id-record-name";
  idValue.textContent = identifier.value;
  setCreatedTooltip(idValue, identifier);
  main.append(idValue);

  const aliases = document.createElement("ul");
  aliases.className = "linked-aliases-list";
  for (const alias of identifier.aliases) {
    const item = document.createElement("li");
    const aliasName = document.createElement("span");
    aliasName.className = "linked-alias-name";
    aliasName.textContent = alias.name;
    setCreatedTooltip(aliasName, alias);
    const groupName = document.createElement("span");
    groupName.className = "linked-alias-group";
    groupName.textContent = alias.groupName;
    item.append(aliasName, groupName);
    aliases.append(item);
  }
  const menu = makeIdentifierMenu(identifier, identifier.aliases, linkIndex);
  row.append(main, aliases, menu);
  return row;
}

// Opens the "Додати ID" dialog through the existing data-add-identifier handler.
function makeAddIdentifierButton(alias) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "icon-button row-add-button";
  button.dataset.addIdentifier = alias.id;
  const label = `Додати ID до ${alias.name}`;
  button.title = label;
  button.setAttribute("aria-label", label);
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M12 5v14M5 12h14");
  icon.append(path);
  button.append(icon);
  return button;
}

function makeAliasMenu(alias, links) {
  const menu = makeMenu("Меню псевдоніма");
  const items = menu.querySelector(".context-menu");
  items.append(menuAction("Перейменувати", { "data-edit-alias": alias.id }));
  items.append(menuAction("Перемістити до підрозділу", { "data-move-alias": alias.id }));
  if (links.length) {
    const submenu = document.createElement("details");
    submenu.className = "row-submenu";
    const summary = document.createElement("summary");
    summary.textContent = "Від’єднати ID";
    const list = document.createElement("div");
    list.className = "context-menu nested-context-menu";
    for (const link of links) {
      const value = alias.identifiers.find((item) => item.id === link.identifierId)?.value ?? "ID";
      list.append(menuAction(`Від’єднати ${value}`, { "data-remove-link": link.id }));
    }
    submenu.append(summary, list);
    items.append(submenu);
  }
  return menu;
}

function makeIdentifierMenu(identifier, aliases, linkIndex) {
  const menu = makeMenu("Меню ID");
  const items = menu.querySelector(".context-menu");
  items.append(menuAction("Додати псевдонім", { "data-add-alias": identifier.id }));
  if (aliases.length) {
    const submenu = document.createElement("details");
    submenu.className = "row-submenu";
    const summary = document.createElement("summary");
    summary.textContent = "Від’єднати псевдонім";
    const list = document.createElement("div");
    list.className = "context-menu nested-context-menu";
    for (const alias of aliases) {
      const link = linkIndex.find(alias.id, identifier.id);
      if (link) list.append(menuAction(`Від’єднати ${alias.name}`, { "data-remove-link": link.id }));
    }
    submenu.append(summary, list);
    items.append(submenu);
  }
  return menu;
}

function makeMenu(label) {
  const details = document.createElement("details");
  details.className = "row-menu";
  const summary = document.createElement("summary");
  summary.textContent = "⋯";
  summary.title = label;
  summary.setAttribute("aria-label", label);
  const content = document.createElement("div");
  content.className = "context-menu";
  details.append(summary, content);
  return details;
}

function menuAction(label, dataAttributes) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  if (Object.hasOwn(dataAttributes, "data-remove-link")) button.className = "danger-action";
  for (const [name, value] of Object.entries(dataAttributes)) button.setAttribute(name, value);
  return button;
}

function createdText(record) {
  const created = formatDateTime(record.createdAt);
  return created ? `Створено: ${created}` : "Дата створення невідома";
}

function setCreatedTooltip(element, record) {
  element.dataset.tooltip = createdText(record);
}

let toastTimer = null;

export function showToast(message, kind = "success") {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.className = `toast ${kind}`;
  toast.hidden = false;
  // Restart the enter animation when toasts follow each other.
  void toast.offsetWidth;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove("visible");
    toastTimer = setTimeout(() => { toast.hidden = true; }, 200);
  }, 1800);
}

function makeHistoryDescription(event) {
  const previous = event.previousValues ?? {};
  const next = event.newValues ?? {};
  const description = document.createElement("div");
  description.className = "history-description";
  let action = "Зафіксовано зміну";
  let values = null;
  if (event.entityType === "group" && event.actionType === "created") {
    action = "Створено підрозділ"; values = [next.name];
  } else if (event.entityType === "group" && event.actionType === "renamed") {
    action = "Підрозділ перейменовано"; values = [previous.name, next.name];
  } else if (event.entityType === "alias" && event.actionType === "created") {
    action = "Створено псевдонім"; values = [next.name];
  } else if (event.entityType === "alias" && event.actionType === "renamed") {
    action = "Псевдонім перейменовано"; values = [previous.name, next.name];
  } else if (event.entityType === "alias" && event.actionType === "moved") {
    action = "Псевдонім переміщено"; values = [`Підрозділ ${previous.groupName}`, `Підрозділ ${next.groupName}`];
  } else if (event.entityType === "identifier" && event.actionType === "created") {
    action = "Створено ID"; values = [next.value];
  } else if (event.entityType === "aliasIdentifierLink" && event.actionType === "added") {
    action = "Додано ID"; values = [next.identifierValue, `до ${next.aliasName}`];
  } else if (event.entityType === "aliasIdentifierLink" && event.actionType === "removed") {
    action = "ID від’єднано"; values = [previous.identifierValue, `від ${previous.aliasName}`];
  }

  const label = document.createElement("strong");
  label.className = "history-action";
  label.textContent = action;
  description.append(label);
  if (values?.[0]) {
    const valueList = document.createElement("span");
    valueList.className = "history-change-values";
    const comparison = (event.entityType === "group" && event.actionType === "renamed")
      || (event.entityType === "alias" && ["renamed", "moved"].includes(event.actionType));
    values.forEach((value, index) => {
      if (index === 1 && comparison) {
        const arrow = document.createElement("span");
        arrow.className = "history-change-arrow";
        arrow.textContent = "→";
        valueList.append(arrow);
      } else if (index > 0) {
        valueList.append(document.createTextNode(" "));
      }
      const valueNode = document.createElement("span");
      valueNode.className = comparison
        ? (index === 0 ? "history-value-old" : "history-value-new")
        : (index === 0 && values.length === 1 ? "history-value-new" : "history-value-context");
      valueNode.textContent = value;
      valueList.append(valueNode);
    });
    description.append(valueList);
  }
  return description;
}

export function renderHistory(events, errorMessage = "") {
  const list = document.querySelector("#history-list");
  list.replaceChildren();
  if (errorMessage) {
    list.append(emptyRow(errorMessage));
    return;
  }
  if (!events.length) {
    list.append(emptyRow("Подій поки немає."));
    return;
  }
  for (const event of events) {
    const item = document.createElement("li");
    item.className = "history-event";
    item.dataset.eventType = event.entityType;
    const marker = document.createElement("span");
    marker.className = "history-event-marker";
    marker.setAttribute("aria-hidden", "true");
    const body = document.createElement("div");
    body.className = "history-event-content";
    const metadata = document.createElement("div");
    metadata.className = "history-event-meta";
    const time = document.createElement("time");
    time.textContent = event.displayTime ?? formatDateTime(event.occurredAt, "Щойно");
    const user = document.createElement("span");
    user.textContent = event.displayUser ?? event.actorEmail ?? `Користувач ${event.actorUid}`;
    metadata.append(time, user);
    body.append(makeHistoryDescription(event), metadata);
    item.append(marker, body);
    list.append(item);
  }
}

// Shows an operation or validation error inside an open dialog (the page status sits behind the modal).
// An empty message clears it. `field`, when given, is marked invalid and focused.
export function setDialogError(dialog, message, field = null) {
  const area = dialog.querySelector(".dialog-error");
  area.textContent = message;
  area.hidden = !message;
  for (const control of dialog.querySelectorAll("[aria-invalid]")) control.removeAttribute("aria-invalid");
  if (message && field) {
    field.setAttribute("aria-invalid", "true");
    field.focus();
  }
}

// Moves the selection highlight without rebuilding the list.
export function updateResultSelection(selected) {
  for (const button of document.querySelectorAll("#results-list [data-select-kind]")) {
    const isSelected = selected?.kind === button.dataset.selectKind && selected.id === button.dataset.selectId;
    button.setAttribute("aria-pressed", String(isSelected));
    button.closest(".record-row")?.classList.toggle("selected", isSelected);
  }
}

// Removes everything the application view shows about the signed-in user (used on sign-out).
export function resetApplicationView() {
  document.querySelector("#sidebar-user-label").textContent = "Користувач";
  document.querySelector("#topbar-user-label").textContent = "Користувач";
  document.querySelector("#sidebar-avatar").textContent = "АМ";
  document.querySelector("#results-title").textContent = "Псевдоніми";
  document.querySelector("#results-summary").textContent = "";
  for (const list of document.querySelectorAll("#groups-nav, #results-list, #history-list")) list.replaceChildren();
  const appError = document.querySelector("#app-error");
  appError.textContent = "";
  appError.hidden = true;
  clearTimeout(toastTimer);
  const toast = document.querySelector("#toast");
  toast.textContent = "";
  toast.classList.remove("visible");
  toast.hidden = true;
  setWorkspaceStatus("");
}
