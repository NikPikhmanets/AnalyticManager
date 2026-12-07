import { ROLE_LABELS, roleFor } from "./access.mjs";
import { loadAccessDocument } from "./access-store.js";
import { logOut, observeAuth, signIn } from "./auth.js";
import { getAuthErrorMessage } from "./auth-errors.mjs";
import { createAuthSession } from "./auth-session.mjs";
import { firebaseSetup } from "./firebase-config.mjs";
import { displayLogin } from "./login.mjs";
import { getOperationErrorMessage, getSyncErrorMessage } from "./operation-errors.mjs";
import { createStore, SYNC_STATES } from "./store.js";
import { applyTheme, readTheme, saveTheme } from "./theme.mjs";
import { createJournalView } from "./ui/journal.js";
import { createNotebooksView } from "./ui/notebooks.js";
import { createTransferView } from "./ui/transfer.js";

const SCREENS = ["loading-view", "config-error-view", "login-view", "no-access-view", "app-view"];
const NO_ACCESS_MESSAGE = "Немає доступу. Зверніться до адміністратора.";

const byId = (id) => document.getElementById(id);
const all = (selector) => document.querySelectorAll(selector);

function showScreen(id) {
  for (const screen of SCREENS) byId(screen).hidden = screen !== id;
}

function showMessage(element, text) {
  element.textContent = text;
  element.hidden = !text;
}

// ---------- Theme (works before sign-in too) ----------

function renderTheme(theme) {
  for (const button of all("[data-theme-choice]")) {
    button.setAttribute("aria-pressed", String(button.dataset.themeChoice === theme));
  }
}

function initTheme() {
  const theme = applyTheme(document.documentElement, readTheme(globalThis.localStorage));
  renderTheme(theme);
  for (const button of all("[data-theme-choice]")) {
    button.addEventListener("click", () => {
      const chosen = applyTheme(document.documentElement, button.dataset.themeChoice);
      renderTheme(chosen);
      if (!saveTheme(globalThis.localStorage, chosen)) {
        console.warn("Не вдалося зберегти вибір теми: localStorage недоступне.");
      }
    });
  }
}

// ---------- Tabs ----------

function selectTab(name, { focus = false } = {}) {
  for (const tab of all("[data-tab]")) {
    const selected = tab.dataset.tab === name;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    byId(tab.getAttribute("aria-controls")).hidden = !selected;
    if (tab.dataset.tab === "notebooks") byId("search-box").hidden = !selected;
    if (tab.dataset.tab === "journal" && selected && document.body.dataset.role) journalView?.open();
    if (selected && focus) tab.focus();
  }
}

function initTabs() {
  const tabs = [...all("[data-tab]")];
  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener("click", () => selectTab(tab.dataset.tab));
    tab.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      const next = tabs[(index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
      selectTab(next.dataset.tab, { focus: true });
    });
  }
}

// ---------- Session ----------

let currentUser = null;
let syncActive = false;
let store = null;
let notebooksView = null;
let journalView = null;
let transferView = null;
let sessionUser = null; // { uid, email, role } while the data listeners run
let latestModel = null; // last workspace snapshot, for the journal (current callsigns, version)

// Errors from the store: listener failures (kind "workspace"/"layout") and failed writes.
const STORE_ERROR_ACTIONS = Object.freeze({ bootstrap: "створити сховище даних", "layout-save": "зберегти розташування блокнотів" });

function reportError(error, action) {
  console.error(`Помилка: ${action}`, error);
  showMessage(byId("app-error"), getOperationErrorMessage(error, action));
}

function onStoreError(kind, error) {
  if (kind === "workspace" || kind === "layout") {
    console.error(`Помилка підписки: ${kind}`, error);
    showMessage(byId("app-error"), getSyncErrorMessage(error));
  } else {
    reportError(error, STORE_ERROR_ACTIONS[kind] ?? kind);
  }
}

function renderSyncState(state) {
  const element = byId("sync-state");
  element.dataset.state = state;
  element.textContent = SYNC_STATES[state] ?? "";
}

const session = createAuthSession({
  // Loads the role, then starts the workspace and layout listeners.
  sync: {
    start: () => { syncActive = true; loadRole(session.generation()); },
    stop: () => {
      if (syncActive) notebooksView?.flush();
      syncActive = false;
      store?.stop();
    },
    isActive: () => syncActive
  },
  onStart: () => showScreen("loading-view"),
  clearLocalState
});

async function loadRole(generation) {
  try {
    const access = await loadAccessDocument();
    if (!session.isCurrent(generation)) return;
    const role = roleFor(currentUser?.email, access);
    if (role) {
      showApplication(role);
      startData(role);
    }
    else showNoAccess(NO_ACCESS_MESSAGE);
  } catch (error) {
    if (!session.isCurrent(generation)) return;
    console.error("Не вдалося прочитати config/access", error);
    showNoAccess(getOperationErrorMessage(error, "перевірити доступ"));
  }
}

function showApplication(role) {
  byId("user-login").textContent = displayLogin(currentUser?.email);
  byId("user-role").textContent = ROLE_LABELS[role];
  document.body.dataset.role = role;
  showScreen("app-view");
}

function startData(role) {
  const user = { uid: currentUser.uid, email: currentUser.email, role };
  sessionUser = user;
  notebooksView.start(user);
  renderSyncState(store.syncState());
  store.start({
    ...user,
    handlers: {
      onWorkspace: (model) => {
        latestModel = model;
        notebooksView.setModel(model);
      },
      onLayout: (layout) => notebooksView.setLayout(layout),
      onSyncState: renderSyncState,
      onError: onStoreError
    }
  }).catch((error) => onStoreError("workspace", error));
}

function showNoAccess(message) {
  byId("no-access-message").textContent = message;
  byId("no-access-user").textContent = displayLogin(currentUser?.email);
  showScreen("no-access-view");
}

// Removes every trace of the previous user's data and UI state.
// currentUser is owned by the auth observer: it already holds the next user when an account switch
// clears the previous user's state.
function clearLocalState() {
  delete document.body.dataset.role;
  byId("user-login").textContent = "";
  byId("user-role").textContent = "";
  byId("no-access-user").textContent = "";
  byId("no-access-message").textContent = NO_ACCESS_MESSAGE;
  showMessage(byId("app-error"), "");
  notebooksView?.reset();
  journalView?.reset();
  transferView?.reset();
  sessionUser = null;
  latestModel = null;
  delete byId("sync-state").dataset.state;
  byId("sync-state").textContent = "";
  for (const element of all("[data-logout-error]")) showMessage(element, "");
  selectTab("notebooks");
}

function showLogin() {
  byId("password").value = "";
  showScreen("login-view");
  byId("login").focus();
}

// ---------- Login form ----------

function initLoginForm() {
  const form = byId("login-form");
  const submit = byId("login-submit");
  const error = byId("login-error");
  const password = byId("password");
  const toggle = byId("password-toggle");

  toggle.addEventListener("click", () => {
    const show = password.type === "password";
    password.type = show ? "text" : "password";
    toggle.setAttribute("aria-pressed", String(show));
    const label = show ? "Сховати пароль" : "Показати пароль";
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showMessage(error, "");
    if (!password.value) {
      showMessage(error, "Введіть пароль.");
      password.focus();
      return;
    }
    submit.disabled = true;
    try {
      await signIn(byId("login").value, password.value);
      password.value = "";
    } catch (signInError) {
      showMessage(error, getAuthErrorMessage(signInError));
    } finally {
      submit.disabled = false;
    }
  });
}

function initLogout() {
  for (const button of all("[data-action=logout]")) {
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await session.logout(logOut);
        currentUser = null;
        showLogin();
      } catch (error) {
        console.error("Не вдалося вийти", error);
        for (const element of all("[data-logout-error]")) {
          showMessage(element, "Не вдалося вийти. Перевірте з’єднання та повторіть спробу.");
        }
      } finally {
        button.disabled = false;
      }
    });
  }
}

// ---------- Start ----------

function initEnvironmentBadge() {
  for (const badge of all("[data-env-badge]")) showMessage(badge, firebaseSetup.label);
}

function start() {
  initTheme();
  if (!firebaseSetup.configured) {
    byId("config-error-message").textContent = firebaseSetup.errorMessage;
    showScreen("config-error-view");
    return;
  }
  initEnvironmentBadge();
  initTabs();
  initLoginForm();
  initLogout();
  store = createStore();
  notebooksView = createNotebooksView({ store, onError: reportError });
  journalView = createJournalView({ store, getModel: () => latestModel, onError: reportError });
  transferView = createTransferView({
    store,
    getSession: () => sessionUser,
    getModel: () => latestModel,
    getNotebookOrder: () => notebooksView.notebookOrder(),
    notify: (text) => notebooksView.notify(text),
    onError: reportError
  });
  observeAuth(
    (user) => {
      currentUser = user;
      if (session.userChanged(user) === "signed-out") showLogin();
    },
    (error) => {
      console.error("Помилка стану входу", error);
      byId("config-error-message").textContent = getAuthErrorMessage(error, "Не вдалося перевірити стан входу. Перезавантажте сторінку.");
      showScreen("config-error-view");
    }
  );
}

start();
