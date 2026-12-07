// Login/Password UI on top of Firebase Email/Password authentication.
// A login maps to a service address `${login}@${LOGIN_DOMAIN}` that is never used for mail:
// the app has no password reset, email verification or registration flows.
export const LOGIN_DOMAIN = "analyticmanager.local";
export const LOGIN_MAX_LENGTH = 64;

const LOGIN_PATTERN = /^[a-z0-9._-]+$/;

function loginError(message) {
  const error = new Error(message);
  error.code = "auth/invalid-login";
  return error;
}

// Logins are case-insensitive: they are compared and sent to Firebase in lowercase.
export function normalizeLogin(value) {
  return String(value ?? "").trim().toLowerCase();
}

export function validateLogin(value) {
  const login = normalizeLogin(value);
  if (!login) throw loginError("Введіть логін.");
  if (login.includes("@")) throw loginError("Введіть лише логін, без «@» і домену. Наприклад: moderator01.");
  if (!LOGIN_PATTERN.test(login)) {
    throw loginError("Логін може містити лише латинські літери, цифри, крапку, дефіс і підкреслення.");
  }
  if (login.length > LOGIN_MAX_LENGTH) throw loginError(`Логін задовгий: не більше ${LOGIN_MAX_LENGTH} символів.`);
  if (login.startsWith(".") || login.endsWith(".") || login.includes("..")) {
    throw loginError("Логін не може починатися чи закінчуватися крапкою або містити дві крапки поспіль.");
  }
  return login;
}

export function loginToServiceEmail(value) {
  return `${validateLogin(value)}@${LOGIN_DOMAIN}`;
}

// For display: service addresses are shown as the login; any other address is shown unchanged.
export function displayLogin(email) {
  const value = String(email ?? "");
  const suffix = `@${LOGIN_DOMAIN}`;
  return value.toLowerCase().endsWith(suffix) ? value.slice(0, -suffix.length) : value;
}
