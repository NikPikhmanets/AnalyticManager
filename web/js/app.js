import { logOut, observeAuth, signIn } from "./auth.js";
import { getAuthErrorMessage } from "./auth-errors.mjs";
import { displayLogin } from "./login.mjs";
import { getErrorField, getOperationErrorMessage, getSyncErrorMessage } from "./operation-errors.mjs";
import { createWorkspaceSync } from "./workspace-sync.mjs";
import { createAuthSession } from "./auth-session.mjs";
import { formatDateTime } from "./format.mjs";
import { planRender, sortAuditEventsNewestFirst } from "./view-model.mjs";
import { firebaseConfig, getFirebaseConfigurationState } from "./firebase-config.mjs";
import { buildAliasViewResults, buildIdentifierViewResults } from "./search.mjs";
import {
  addIdentifierToAlias,
  createAlias,
  createGroup,
  removeIdentifierFromAlias,
  setLiveCollections,
  subscribeToCollection,
  updateAlias,
  updateGroup
} from "./data.js";
import {
  clearLoginError,
  renderHistory,
  renderResults,
  setWorkspaceStatus,
  showApplication,
  showApplicationError,
  showAuthStateError,
  showConfigurationError,
  showLogin,
  showLoginError,
  setDialogError,
  showLoading,
  resetApplicationView,
  showToast,
  updateResultSelection
} from "./ui.js";

const { configured: firebaseConfigured, errorMessage: firebaseConfigurationError } =
  getFirebaseConfigurationState(firebaseConfig);
const loginForm = document.querySelector("#login-form");
const loginButton = loginForm.querySelector('button[type="submit"]');
const logoutButton = document.querySelector("#logout-button");
const groupForm = document.querySelector("#group-form");
const groupDialog = document.querySelector("#group-dialog");
const groupDialogTitle = document.querySelector("#group-dialog-title");
const groupSubmit = document.querySelector("#group-submit");
const aliasForm = document.querySelector("#alias-form");
const aliasDialog = document.querySelector("#alias-dialog");
const aliasDialogTitle = document.querySelector("#alias-dialog-title");
const aliasSubmit = document.querySelector("#alias-submit");
const identifierForm = document.querySelector("#identifier-form");
const identifierDialog = document.querySelector("#identifier-dialog");
const identifierDialogTitle = document.querySelector("#identifier-dialog-title");
const newIdentifierInput = document.querySelector("#new-identifier");
const identifierSubmit = document.querySelector("#identifier-submit");
const associationForm = document.querySelector("#association-form");
const associationDialog = document.querySelector("#association-dialog");
const associationDialogTitle = document.querySelector("#association-dialog-title");
const aliasChoice = document.querySelector("#alias-choice");
const newAliasFields = document.querySelector("#new-alias-fields");
const newAliasName = document.querySelector("#new-alias-name");
const associationGroup = document.querySelector("#association-group");
const associationSubmit = document.querySelector("#association-submit");
const resultsList = document.querySelector("#results-list");
const groupsNav = document.querySelector("#groups-nav");
const sidebarAddGroupButton = document.querySelector("#sidebar-add-group");
const groupsPageTitle = document.querySelector("#groups-page-title");
const renameSelectedGroupButton = document.querySelector("#rename-selected-group");
const resultsSearch = document.querySelector("#results-search");
const viewModeButtons = [...document.querySelectorAll("[data-view-mode]")];
const addButton = document.querySelector("#add-button");
const historyList = document.querySelector("#history-list");
const historyPage = document.querySelector("#history-page");
const groupsPage = document.querySelector("#groups-page");
const sidebar = document.querySelector("#sidebar");
const navToggle = document.querySelector("#nav-toggle");
const themeToggle = document.querySelector("#theme-toggle");

let signInInProgress = false;
let submittingGroup = false;
let submittingAlias = false;
let submittingIdentifier = false;
let submittingAssociation = false;
let editingGroupId = null;
let editingAliasId = null;
let selectedAliasForIdentifier = null;
let selectedIdentifierForAlias = null;
let currentViewMode = "alias";
let selectedGroupId = "";
let selectedResult = null;
let groups = [];
let aliases = [];
let identifiers = [];
let aliasIdentifierLinks = [];
let auditEvents = [];
let auditReadError = "";

const passwordInput = document.querySelector("#password");
const passwordToggle = document.querySelector("#password-toggle");
const EYE_ICON = '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>';
const EYE_OFF_ICON = '<path d="M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.9 9.9 0 0 0 4.4-1M9.9 9.9a3 3 0 0 0 4.2 4.2"/>';

function setPasswordVisible(visible) {
  passwordInput.type = visible ? "text" : "password";
  const label = visible ? "Приховати пароль" : "Показати пароль";
  passwordToggle.setAttribute("aria-label", label);
  passwordToggle.setAttribute("aria-pressed", String(visible));
  passwordToggle.title = label;
  passwordToggle.querySelector("svg").innerHTML = visible ? EYE_OFF_ICON : EYE_ICON;
}

passwordToggle.addEventListener("click", () => {
  setPasswordVisible(passwordInput.type === "password");
  passwordInput.focus();
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (signInInProgress || !firebaseConfigured) return;
  signInInProgress = true;
  clearLoginError();
  loginButton.disabled = true;
  loginButton.textContent = "Входимо…";
  const formData = new FormData(loginForm);
  try {
    await signIn(String(formData.get("login") ?? ""), String(formData.get("password") ?? ""));
    passwordInput.value = "";
    setPasswordVisible(false);
  } catch (error) {
    showLoginError(getAuthErrorMessage(error));
  } finally {
    signInInProgress = false;
    loginButton.disabled = false;
    loginButton.textContent = "Увійти";
  }
});

// Listeners are closed before signOut; a failed sign-out resumes them and keeps the current state.
logoutButton.addEventListener("click", async () => {
  try {
    await authSession.logout(logOut);
  } catch (error) {
    console.error("Не вдалося вийти", error);
    showApplicationError("Не вдалося вийти. Перевірте з’єднання та повторіть спробу.");
  }
});

// Shows a failed dialog operation inside that dialog; the dialog and entered values stay as they are.
function showDialogOperationError(dialog, error, action, fields = {}, prefix = "") {
  setDialogError(dialog, `${prefix}${getOperationErrorMessage(error, action)}`, fields[getErrorField(error)] ?? null);
}

// Live data: after sign-in every collection is followed through onSnapshot (see workspace-sync.mjs).
// Local operations do not reload data; their writes arrive through the same listeners, so a stale
// manual reload can never overwrite a newer snapshot.
const workspaceSync = createWorkspaceSync({
  subscribe: subscribeToCollection,
  onChange: applyCollectionUpdate,
  onError: handleSyncError
});
let workspaceReady = false;
let syncErrorMessage = "";
let renderScheduled = false;
let resultsRenderPending = false;
let changedCollections = new Set();

// Validation reads in data.js (duplicate names, existing group) use the live data instead of
// re-reading whole collections with getDocs; they fall back to getDocs when a listener is not live.
setLiveCollections((name) => (workspaceSync.isLive(name) ? workspaceSync.get(name) : null));

function applyCollectionUpdate(name, documents) {
  if (name === "groups") groups = documents;
  else if (name === "aliases") aliases = documents;
  else if (name === "identifiers") identifiers = documents;
  else if (name === "aliasIdentifierLinks") aliasIdentifierLinks = documents;
  else if (name === "auditEvents") {
    auditEvents = sortAuditEventsNewestFirst(documents);
    auditReadError = "";
  }
  changedCollections.add(name);
  scheduleRender();
}

function handleSyncError(name, error) {
  console.error(`Не вдалося отримати оновлення колекції ${name}`, error);
  const message = getSyncErrorMessage(error);
  if (name === "auditEvents") {
    auditReadError = `Історію змін не вдалося завантажити. ${message}`;
    if (!historyPage.hidden) renderHistoryEvents();
    return;
  }
  syncErrorMessage = message;
  setWorkspaceStatus(message, "error");
}

// Several collections usually change together (a record and its audit event): render once per frame.
function scheduleRender() {
  if (renderScheduled) return;
  renderScheduled = true;
  const schedule = window.requestAnimationFrame?.bind(window) ?? ((callback) => setTimeout(callback, 16));
  schedule(() => {
    renderScheduled = false;
    renderWorkspace();
  });
}

// Re-renders only the parts built from the collections that changed, and only visible pages
// (showPage renders a page when it is opened). An audit event alone no longer rebuilds the list.
function renderWorkspace() {
  if (!workspaceSync.isActive()) return;
  const changed = changedCollections;
  changedCollections = new Set();
  const ready = workspaceSync.isReady();
  const firstRender = ready && !workspaceReady;
  if (firstRender) {
    workspaceReady = true;
    if (!syncErrorMessage) setWorkspaceStatus("");
  }
  const plan = planRender(changed, {
    ready, firstRender, groupsPageVisible: !groupsPage.hidden, historyPageVisible: !historyPage.hidden
  });
  if (plan.history) renderHistoryEvents();
  if (plan.navigation) renderGroupNavigation();
  if (!plan.results) return;
  // Re-rendering the list would close a row menu the user has open; refresh it when the menu closes.
  if (resultsList.querySelector(".row-menu[open]")) resultsRenderPending = true;
  else updateResults();
}

const authSession = createAuthSession({
  sync: workspaceSync,
  onStart: prepareWorkspaceLoading,
  clearLocalState
});

function prepareWorkspaceLoading() {
  workspaceReady = false;
  syncErrorMessage = "";
  auditReadError = "";
  changedCollections = new Set();
  setWorkspaceStatus("Завантажуємо підрозділи, псевдоніми та ID…");
  if (!historyPage.hidden) renderHistoryEvents();
}

// Removes the previous user's data and every piece of UI state from memory and the page.
// Firestore itself is not touched. Listeners are stopped by the session before this runs.
function clearLocalState() {
  groups = [];
  aliases = [];
  identifiers = [];
  aliasIdentifierLinks = [];
  auditEvents = [];
  auditReadError = "";
  syncErrorMessage = "";
  workspaceReady = false;
  resultsRenderPending = false;
  changedCollections = new Set();

  selectedResult = null;
  selectedGroupId = "";
  currentViewMode = "alias";
  for (const button of viewModeButtons) {
    const active = button.dataset.viewMode === currentViewMode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }
  resultsSearch.value = "";

  editingGroupId = null;
  editingAliasId = null;
  selectedAliasForIdentifier = null;
  selectedIdentifierForAlias = null;
  closeRowMenus();
  for (const [dialog, form, title, defaultTitle] of [
    [groupDialog, groupForm, groupDialogTitle, "Новий підрозділ"],
    [aliasDialog, aliasForm, aliasDialogTitle, "Новий псевдонім"],
    [identifierDialog, identifierForm, identifierDialogTitle, "Додати ID"],
    [associationDialog, associationForm, associationDialogTitle, "Додати псевдонім"]
  ]) {
    if (dialog.open) dialog.close();
    form.reset();
    setDialogError(dialog, "");
    title.textContent = defaultTitle;
  }
  aliasForm.elements.groupId.replaceChildren();
  aliasChoice.replaceChildren();
  associationGroup.replaceChildren();

  groupsPage.hidden = false;
  historyPage.hidden = true;
  for (const button of document.querySelectorAll("[data-page-target]")) {
    button.classList.remove("active");
    button.removeAttribute("aria-current");
  }
  sidebar.classList.remove("nav-open");
  navToggle.setAttribute("aria-expanded", "false");

  resetApplicationView();
  updateGroupHeading();
  updateAddButton();

  loginForm.reset();
  setPasswordVisible(false);
  clearLoginError();
}

function sortedGroups() {
  return [...groups].sort((left, right) => left.name.localeCompare(right.name));
}

function renderGroupNavigation() {
  if (selectedGroupId && !groups.some((group) => group.id === selectedGroupId)) selectedGroupId = "";
  const groupsPageActive = !groupsPage.hidden;
  const aliasCounts = new Map();
  for (const alias of aliases) aliasCounts.set(alias.groupId, (aliasCounts.get(alias.groupId) ?? 0) + 1);
  const knownGroupIds = new Set(groups.map((group) => group.id));
  const totalAliases = aliases.filter((alias) => knownGroupIds.has(alias.groupId)).length;

  groupsNav.replaceChildren(
    makeGroupNavItem("", "Усі підрозділи", totalAliases, groupsPageActive),
    ...sortedGroups().map((group) =>
      makeGroupNavItem(group.id, group.name, aliasCounts.get(group.id) ?? 0, groupsPageActive))
  );
}

function makeGroupNavItem(groupId, name, aliasCount, groupsPageActive) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = `nav-link group-nav-link${groupId ? "" : " all-groups-link"}`;
  button.dataset.groupId = groupId;
  const active = groupsPageActive && selectedGroupId === groupId;
  button.classList.toggle("active", active);
  if (active) button.setAttribute("aria-current", "page");
  const label = document.createElement("span");
  label.className = "group-nav-name";
  label.textContent = name;
  button.title = name;
  const count = document.createElement("span");
  count.className = "group-nav-count";
  count.textContent = String(aliasCount);
  count.setAttribute("aria-label", `${aliasCount} псевдонімів`);
  button.append(label, count);
  item.append(button);
  return item;
}

function selectGroup(groupId) {
  if (selectedGroupId !== groupId) selectedResult = null;
  selectedGroupId = groupId;
  showPage("groups-page");
}

function updateGroupHeading() {
  const group = groups.find((item) => item.id === selectedGroupId);
  groupsPageTitle.textContent = group?.name ?? "Усі підрозділи";
  renameSelectedGroupButton.hidden = !group;
  const label = group ? `Перейменувати підрозділ ${group.name}` : "Перейменувати підрозділ";
  renameSelectedGroupButton.title = label;
  renameSelectedGroupButton.setAttribute("aria-label", label);
}

function emptyResultsMessage() {
  if (resultsSearch.value.trim()) return "За запитом нічого не знайдено.";
  if (selectedGroupId) {
    return currentViewMode === "identifier"
      ? "У цьому підрозділі ще немає пов’язаних ID."
      : "У цьому підрозділі ще немає псевдонімів.";
  }
  return "Даних поки немає.";
}

function updateResults() {
  resultsRenderPending = false;
  const options = {
    groups,
    aliases,
    identifiers,
    links: aliasIdentifierLinks,
    groupId: selectedGroupId,
    query: resultsSearch.value
  };
  const results = currentViewMode === "identifier"
    ? buildIdentifierViewResults(options)
    : buildAliasViewResults(options);
  if (!selectionExists(results, currentViewMode, selectedResult)) selectedResult = null;
  updateGroupHeading();
  renderResults(results, currentViewMode, resultsSearch.value, selectedResult, aliasIdentifierLinks, identifiers, emptyResultsMessage());
  updateAddButton();
}

function selectionExists(results, mode, selection) {
  if (!selection) return false;
  if (mode === "alias" && selection.kind === "alias") {
    return results.some((group) => group.aliases.some((alias) => alias.id === selection.id));
  }
  return mode === "identifier" && selection.kind === "identifier"
    && results.some((identifier) => identifier.id === selection.id);
}

// The main "Додати" button always adds an alias. In ID mode with a selected ID it
// links an existing or new alias to that ID; adding an ID to an alias uses the row "+" button.
function updateAddButton() {
  const label = currentViewMode === "identifier" && selectedResult?.kind === "identifier"
    ? "Додати псевдонім до вибраного ID"
    : "Додати псевдонім";
  addButton.title = label;
  addButton.setAttribute("aria-label", label);
}

groupsNav.addEventListener("click", (event) => {
  const button = event.target.closest("[data-group-id]");
  if (button) selectGroup(button.dataset.groupId);
});
sidebarAddGroupButton.addEventListener("click", () => openGroupDialog());
renameSelectedGroupButton.addEventListener("click", () => {
  const group = groups.find((item) => item.id === selectedGroupId);
  if (group) openGroupDialog(group);
});
resultsSearch.addEventListener("input", updateResults);

for (const button of viewModeButtons) {
  button.addEventListener("click", () => {
    currentViewMode = button.dataset.viewMode;
    selectedResult = null;
    for (const item of viewModeButtons) {
      const active = item === button;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", String(active));
    }
    updateResults();
  });
}

resultsList.addEventListener("click", async (event) => {
  const copyButton = event.target.closest("[data-copy-value]");
  if (copyButton) {
    event.stopPropagation();
    if (copyButton.dataset.selectKind) selectResult(copyButton.dataset.selectKind, copyButton.dataset.selectId);
    await copyValue(copyButton.dataset.copyValue);
    return;
  }

  const addGroupButton = event.target.closest("[data-create-group]");
  if (addGroupButton) {
    closeRowMenus();
    openGroupDialog();
    return;
  }

  const editAliasButton = event.target.closest("[data-edit-alias], [data-move-alias]");
  if (editAliasButton) {
    closeRowMenus();
    const alias = aliases.find((item) => item.id === editAliasButton.dataset.editAlias || item.id === editAliasButton.dataset.moveAlias);
    if (alias) openAliasDialog(alias, Boolean(editAliasButton.dataset.moveAlias));
    return;
  }

  const addIdentifierButton = event.target.closest("[data-add-identifier]");
  if (addIdentifierButton) {
    closeRowMenus();
    const alias = aliases.find((item) => item.id === addIdentifierButton.dataset.addIdentifier);
    if (alias) openIdentifierDialog(alias.id);
    return;
  }

  const addAliasButton = event.target.closest("[data-add-alias]");
  if (addAliasButton) {
    closeRowMenus();
    const identifier = identifiers.find((item) => item.id === addAliasButton.dataset.addAlias);
    if (identifier) openAssociationDialog(identifier.id);
    return;
  }

  const unlinkButton = event.target.closest("[data-remove-link]");
  if (unlinkButton) {
    closeRowMenus();
    await unlinkIdentifierFromAlias(unlinkButton.dataset.removeLink);
    return;
  }

  const selectButton = event.target.closest("[data-select-kind]");
  if (selectButton) selectResult(selectButton.dataset.selectKind, selectButton.dataset.selectId);
});

function selectResult(kind, id) {
  selectedResult = { kind, id };
  updateResultSelection(selectedResult);
  updateAddButton();
}

async function copyValue(value) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
    await navigator.clipboard.writeText(value);
    showToast("Скопійовано в буфер");
  } catch (error) {
    console.error("Не вдалося скопіювати значення", error);
    showToast("Не вдалося скопіювати. Перевірте дозвіл на буфер обміну.", "error");
  }
}

async function unlinkIdentifierFromAlias(linkId) {
  const session = authSession.generation();
  try {
    await removeIdentifierFromAlias(linkId);
    if (!authSession.isCurrent(session)) return;
    setWorkspaceStatus("ID від’єднано. Спільний запис залишився.", "success");
  } catch (error) {
    if (!authSession.isCurrent(session)) return;
    console.error("Не вдалося від’єднати ID", error);
    setWorkspaceStatus(getOperationErrorMessage(error, "від’єднати ID"), "error");
  }
}

addButton.addEventListener("click", () => {
  if (currentViewMode === "identifier" && selectedResult?.kind === "identifier") {
    openAssociationDialog(selectedResult.id);
  } else {
    openAliasDialog();
  }
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".row-menu")) closeRowMenus();
});

// Open a row menu upwards when there is not enough room below it in the viewport.
resultsList.addEventListener("toggle", (event) => {
  const menu = event.target;
  if (!menu.matches?.(".row-menu")) return;
  menu.classList.remove("open-up");
  if (!menu.open) {
    if (resultsRenderPending && !resultsList.querySelector(".row-menu[open]")) updateResults();
    return;
  }
  const popover = menu.querySelector(":scope > .context-menu");
  const menuTop = menu.getBoundingClientRect().top;
  const { bottom, height } = popover.getBoundingClientRect();
  if (bottom > window.innerHeight - 8 && menuTop - height > 8) menu.classList.add("open-up");
}, true);

function closeRowMenus() {
  for (const menu of document.querySelectorAll(".row-menu[open], .row-submenu[open]")) menu.open = false;
}

function openGroupDialog(group = null) {
  editingGroupId = group?.id ?? null;
  groupDialogTitle.textContent = group ? "Перейменувати підрозділ" : "Новий підрозділ";
  groupForm.elements.name.value = group?.name ?? "";
  groupSubmit.textContent = group ? "Зберегти" : "Створити";
  setDialogError(groupDialog, "");
  if (!groupDialog.open) groupDialog.showModal();
  groupForm.elements.name.focus();
}

function populateGroupSelect(select, selectedId = "") {
  select.replaceChildren();
  for (const group of sortedGroups()) {
    const option = document.createElement("option");
    option.value = group.id;
    option.textContent = group.name;
    select.append(option);
  }
  if (selectedId && groups.some((group) => group.id === selectedId)) select.value = selectedId;
}

function openAliasDialog(alias = null, focusGroup = false) {
  if (groups.length === 0 && !alias) {
    setWorkspaceStatus("Спочатку створіть підрозділ.", "error");
    return;
  }
  editingAliasId = alias?.id ?? null;
  aliasDialogTitle.textContent = alias ? (focusGroup ? "Перемістити псевдонім" : "Редагувати псевдонім") : "Новий псевдонім";
  aliasForm.elements.name.value = alias?.name ?? "";
  populateGroupSelect(aliasForm.elements.groupId, alias?.groupId ?? selectedGroupId);
  aliasSubmit.textContent = alias ? "Зберегти" : "Створити";
  setDialogError(aliasDialog, "");
  if (!aliasDialog.open) aliasDialog.showModal();
  (focusGroup ? aliasForm.elements.groupId : aliasForm.elements.name).focus();
}

// Opened by the alias row "+" button. An entered value that already exists globally is reused
// by addIdentifierToAlias; a value already linked to this alias is rejected inside the dialog.
function openIdentifierDialog(aliasId) {
  selectedAliasForIdentifier = aliases.find((item) => item.id === aliasId) ?? null;
  if (!selectedAliasForIdentifier) return;
  identifierForm.reset();
  setDialogError(identifierDialog, "");
  identifierDialogTitle.textContent = `Додати ID до ${selectedAliasForIdentifier.name}`;
  if (!identifierDialog.open) identifierDialog.showModal();
  newIdentifierInput.focus();
}

function openAssociationDialog(identifierId) {
  selectedIdentifierForAlias = identifiers.find((item) => item.id === identifierId) ?? null;
  if (!selectedIdentifierForAlias) return;
  associationForm.reset();
  associationDialogTitle.textContent = `Додати псевдонім до ID ${selectedIdentifierForAlias.value}`;
  populateAssociationAliasOptions(identifierId);
  populateGroupSelect(associationGroup, selectedGroupId);
  updateAssociationDialogFields();
  setDialogError(associationDialog, "");
  if (!associationDialog.open) associationDialog.showModal();
  (aliasChoice.value === "__new__" ? newAliasName : aliasChoice).focus();
}

function populateAssociationAliasOptions(identifierId, selectedAliasId = null) {
  aliasChoice.replaceChildren();
  const alreadyLinked = new Set(aliasIdentifierLinks.filter((link) => link.identifierId === identifierId).map((link) => link.aliasId));
  for (const alias of [...aliases].filter((item) => !alreadyLinked.has(item.id)).sort((a, b) => a.name.localeCompare(b.name))) {
    const groupName = groups.find((group) => group.id === alias.groupId)?.name ?? "";
    const option = document.createElement("option");
    option.value = alias.id;
    option.textContent = groupName ? `${alias.name} · ${groupName}` : alias.name;
    aliasChoice.append(option);
  }
  const createOption = document.createElement("option");
  createOption.value = "__new__";
  createOption.textContent = "Створити псевдонім…";
  aliasChoice.append(createOption);
  if (selectedAliasId && [...aliasChoice.options].some((option) => option.value === selectedAliasId)) aliasChoice.value = selectedAliasId;
  else if (aliasChoice.options.length === 1) aliasChoice.value = "__new__";
}

aliasChoice.addEventListener("change", updateAssociationDialogFields);
function updateAssociationDialogFields() {
  const createNewAlias = aliasChoice.value === "__new__";
  newAliasFields.hidden = !createNewAlias;
  newAliasName.required = createNewAlias;
  associationGroup.required = createNewAlias;
  associationSubmit.textContent = createNewAlias ? "Створити й додати" : "Додати";
}

groupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submittingGroup) return;
  submittingGroup = true;
  groupSubmit.disabled = true;
  const wasEditing = Boolean(editingGroupId);
  const session = authSession.generation();
  try {
    let createdGroupId = null;
    if (wasEditing) await updateGroup(editingGroupId, groupForm.elements.name.value);
    else createdGroupId = (await createGroup(groupForm.elements.name.value)).id;
    if (!authSession.isCurrent(session)) return;
    setDialogError(groupDialog, "");
    groupDialog.close();
    // Select the new group once its snapshot has arrived.
    if (createdGroupId && await workspaceSync.waitFor(() => groups.some((group) => group.id === createdGroupId))) {
      selectGroup(createdGroupId);
    }
    if (!authSession.isCurrent(session)) return;
    setWorkspaceStatus(wasEditing ? "Підрозділ перейменовано." : "Підрозділ створено.", "success");
  } catch (error) {
    if (!authSession.isCurrent(session)) return;
    console.error("Не вдалося зберегти підрозділ", error);
    showDialogOperationError(groupDialog, error, "зберегти підрозділ", { name: groupForm.elements.name });
  } finally {
    submittingGroup = false;
    groupSubmit.disabled = false;
  }
});

aliasForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submittingAlias || groups.length === 0) return;
  submittingAlias = true;
  aliasSubmit.disabled = true;
  const wasEditing = Boolean(editingAliasId);
  const name = aliasForm.elements.name.value;
  const groupId = aliasForm.elements.groupId.value;
  if (wasEditing) {
    const original = aliases.find((item) => item.id === editingAliasId);
    if (original && original.groupId !== groupId) {
      const from = groups.find((group) => group.id === original.groupId)?.name ?? "іншого підрозділу";
      const to = groups.find((group) => group.id === groupId)?.name ?? "вибраного підрозділу";
      if (!window.confirm(`Перемістити «${original.name}» із підрозділу «${from}» до «${to}»?`)) {
        submittingAlias = false;
        aliasSubmit.disabled = false;
        setWorkspaceStatus("Переміщення скасовано.");
        return;
      }
    }
  }
  const session = authSession.generation();
  try {
    if (wasEditing) await updateAlias(editingAliasId, name, groupId);
    else await createAlias(name, groupId);
    if (!authSession.isCurrent(session)) return;
    setDialogError(aliasDialog, "");
    aliasDialog.close();
    setWorkspaceStatus(wasEditing ? "Псевдонім збережено." : "Псевдонім створено.", "success");
  } catch (error) {
    if (!authSession.isCurrent(session)) return;
    console.error("Не вдалося зберегти псевдонім", error);
    showDialogOperationError(aliasDialog, error, "зберегти псевдонім", { name: aliasForm.elements.name, group: aliasForm.elements.groupId });
  } finally {
    submittingAlias = false;
    aliasSubmit.disabled = false;
  }
});

identifierForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submittingIdentifier || !selectedAliasForIdentifier) return;
  submittingIdentifier = true;
  identifierSubmit.disabled = true;
  setDialogError(identifierDialog, "");
  const session = authSession.generation();
  try {
    await addIdentifierToAlias(selectedAliasForIdentifier.id, newIdentifierInput.value);
    if (!authSession.isCurrent(session)) return;
    identifierDialog.close();
    setWorkspaceStatus("ID пов’язано з псевдонімом.", "success");
  } catch (error) {
    if (!authSession.isCurrent(session)) return;
    console.error("Не вдалося додати ID", error);
    if (error?.code === "data/duplicate-link") {
      setDialogError(identifierDialog, "Цей ID уже додано до цього псевдоніма.", newIdentifierInput);
    } else {
      showDialogOperationError(identifierDialog, error, "додати ID", { identifier: newIdentifierInput });
    }
  } finally {
    submittingIdentifier = false;
    identifierSubmit.disabled = false;
  }
});

associationForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submittingAssociation || !selectedIdentifierForAlias) return;
  submittingAssociation = true;
  associationSubmit.disabled = true;
  let createdAliasId = null;
  setDialogError(associationDialog, "");
  const session = authSession.generation();
  try {
    let aliasId = aliasChoice.value;
    if (aliasId === "__new__") {
      aliasId = (await createAlias(newAliasName.value, associationGroup.value)).id;
      createdAliasId = aliasId;
    }
    await addIdentifierToAlias(aliasId, selectedIdentifierForAlias.value);
    if (!authSession.isCurrent(session)) return;
    associationDialog.close();
    setWorkspaceStatus("Псевдонім пов’язано з ID.", "success");
  } catch (error) {
    if (!authSession.isCurrent(session)) return;
    console.error("Не вдалося пов’язати псевдонім з ID", error);
    if (createdAliasId) {
      // The alias was saved but the link was not: keep the dialog open with that alias selected,
      // so "Додати" retries only the link instead of creating the alias again.
      await workspaceSync.waitFor(() => aliases.some((alias) => alias.id === createdAliasId));
      if (!authSession.isCurrent(session)) return;
      populateAssociationAliasOptions(selectedIdentifierForAlias.id, createdAliasId);
      updateAssociationDialogFields();
    }
    showDialogOperationError(associationDialog, error, "додати псевдонім", { name: newAliasName, group: associationGroup },
      createdAliasId ? "Псевдонім створено, але ID не вдалося додати до нього. " : "");
  } finally {
    submittingAssociation = false;
    associationSubmit.disabled = false;
  }
});

for (const dialog of [groupDialog, aliasDialog, identifierDialog, associationDialog]) {
  dialog.addEventListener("input", () => setDialogError(dialog, ""));
}
for (const closeButton of document.querySelectorAll("[data-close-dialog]")) {
  closeButton.addEventListener("click", () => closeButton.closest("dialog").close());
}
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}

function renderHistoryEvents() {
  if (!auditReadError && workspaceSync.isActive() && !workspaceSync.hasReceived("auditEvents")) {
    renderHistory([], "Завантажуємо історію змін…");
    return;
  }
  const events = auditEvents.map((event) => ({
    ...event,
    displayTime: formatDateTime(event.occurredAt, "Щойно"),
    displayUser: displayLogin(event.actorEmail) || `Користувач ${event.actorUid}`
  }));
  renderHistory(events, auditReadError);
}

function showPage(pageId) {
  groupsPage.hidden = pageId !== "groups-page";
  historyPage.hidden = pageId !== "history-page";
  renderGroupNavigation();
  for (const button of document.querySelectorAll("[data-page-target]")) {
    const active = button.dataset.pageTarget === pageId;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  sidebar.classList.remove("nav-open");
  navToggle.setAttribute("aria-expanded", "false");
  if (pageId === "history-page") renderHistoryEvents();
  else updateResults();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

for (const button of document.querySelectorAll("[data-page-target]")) {
  button.addEventListener("click", () => showPage(button.dataset.pageTarget));
}
navToggle.addEventListener("click", () => {
  const open = sidebar.classList.toggle("nav-open");
  navToggle.setAttribute("aria-expanded", String(open));
  navToggle.setAttribute("aria-label", open ? "Закрити навігацію" : "Відкрити навігацію");
});

function applyTheme(theme, persist = false) {
  document.documentElement.dataset.theme = theme;
  const nextTheme = theme === "dark" ? "світлу" : "темну";
  themeToggle.setAttribute("aria-label", `Перемкнути на ${nextTheme} тему`);
  themeToggle.title = `Перемкнути на ${nextTheme} тему`;
  document.querySelector("#theme-label").textContent = theme === "dark" ? "Темна" : "Світла";
  const icon = themeToggle.querySelector("svg");
  icon.innerHTML = theme === "dark"
    ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l-1.42 1.42m11.3-11.3 1.42-1.42"/>'
    : '<path d="M20.2 15.2A8.5 8.5 0 0 1 8.8 3.8 8.6 8.6 0 1 0 20.2 15.2Z"/>';
  if (persist) {
    try { localStorage.setItem("analitycmanager-theme", theme); } catch { /* Local storage may be unavailable. */ }
  }
}

let savedTheme = null;
try { savedTheme = localStorage.getItem("analitycmanager-theme"); } catch { /* Local storage may be unavailable. */ }
applyTheme(savedTheme === "light" || savedTheme === "dark"
  ? savedTheme
  : (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
themeToggle.addEventListener("click", () => {
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", true);
});

if (!firebaseConfigured) {
  showConfigurationError(firebaseConfigurationError);
} else {
  showLoading();
  observeAuth((user) => {
    // The session clears the previous user's state before another account's data is loaded.
    authSession.userChanged(user);
    if (user) showApplication(user);
    else showLogin();
  }, (error) => {
    showAuthStateError(getAuthErrorMessage(error, "Не вдалося перевірити стан входу. Перезавантажте сторінку або зверніться до адміністратора."));
  });
}
