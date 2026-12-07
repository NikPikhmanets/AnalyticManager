// Seeds the LOCAL emulators (npm run emulators) with test accounts and config/access.
// Never points at a real Firebase project: the demo- project ID exists only in the emulators.
// Test accounts (local emulators only, password for all: test-password-1):
//   editor   → editor@analyticmanager.local   (role editor)
//   viewer   → viewer@analyticmanager.local   (role viewer)
//   stranger → stranger@analyticmanager.local (no role)
const PROJECT_ID = "demo-analyticmanager";
const AUTH = "http://127.0.0.1:9099";
const FIRESTORE = "http://127.0.0.1:8080";
const PASSWORD = "test-password-1";
const OWNER = { Authorization: "Bearer owner", "Content-Type": "application/json" };

const users = ["editor", "viewer", "stranger"].map((login) => `${login}@analyticmanager.local`);

async function request(url, options) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, body };
}

async function createUser(email) {
  const result = await request(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`, {
    method: "POST",
    headers: OWNER,
    body: JSON.stringify({ email, password: PASSWORD })
  });
  if (result.ok) return "created";
  if (result.body?.error?.message === "EMAIL_EXISTS") return "exists";
  throw new Error(`Auth emulator: ${email}: ${JSON.stringify(result.body)}`);
}

const stringArray = (values) => ({ arrayValue: { values: values.map((stringValue) => ({ stringValue })) } });

async function writeAccess() {
  const url = `${FIRESTORE}/v1/projects/${PROJECT_ID}/databases/(default)/documents/config/access`;
  const result = await request(url, {
    method: "PATCH",
    headers: OWNER,
    body: JSON.stringify({ fields: { editors: stringArray([users[0]]), viewers: stringArray([users[1]]) } })
  });
  if (!result.ok) throw new Error(`Firestore emulator: config/access: ${JSON.stringify(result.body)}`);
}

try {
  for (const email of users) console.log(`${email}: ${await createUser(email)}`);
  await writeAccess();
  console.log("config/access: written");
  console.log("Open http://localhost:5000/?emulator and sign in as editor, viewer or stranger.");
} catch (error) {
  console.error(error.message);
  console.error("Are the emulators running? Start them with: npm run emulators");
  process.exitCode = 1;
}
