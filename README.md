# AnalitycManager

A lightweight shared application for managing groups, aliases, and identifiers.

## Technology

- HTML5, CSS3, and Vanilla JavaScript ES modules
- Firebase Authentication
- Cloud Firestore
- Official Firebase Web SDK

## Project Structure

```text
AnalitycManager/
├── AGENTS.md
├── PROJECT_PROMPT.md
├── CODE_REVIEW.md
├── README.md
├── firebase.json
├── firestore.rules
├── package.json
├── package-lock.json
├── tests/
│   ├── auth-errors.test.mjs
│   ├── auth-session.test.mjs
│   ├── audit.test.mjs
│   ├── data-config.test.mjs
│   ├── firestore-rules.test.mjs
│   ├── firebase-config.test.mjs
│   ├── identifier-ids.test.mjs
│   ├── live-sync.test.mjs
│   ├── login.test.mjs
│   ├── operation-errors.test.mjs
│   ├── search.test.mjs
│   ├── support/fake-firestore.mjs
│   ├── update-alias.test.mjs
│   ├── validation.test.mjs
│   ├── view-model.test.mjs
│   └── workspace-sync.test.mjs
└── web/
    ├── index.html
    ├── css/styles.css
    └── js/
        ├── app.js
        ├── auth.js
        ├── auth-errors.mjs
        ├── auth-session.mjs
        ├── data.js
        ├── firebase-api-key.example.mjs
        ├── firebase-api-key.mjs   (git-ignored, created locally)
        ├── firebase-config.mjs
        ├── firebase.js
        ├── format.mjs
        ├── login.mjs
        ├── operation-errors.mjs
        ├── search.mjs
        ├── ui.js
        ├── validation.mjs
        ├── view-model.mjs
        └── workspace-sync.mjs
```

## Development Status

The web application supports group and alias management, identifier links, and relationship browsing in Alias → Identifiers and Identifier → Aliases modes. Both modes support an All groups default, group filtering, and case-insensitive partial search across group, alias, and identifier values. Clicking an ID value copies it to the clipboard and shows a short "Скопійовано в буфер" toast in the bottom-right corner; in Identifier → Aliases mode the click also selects that ID. Alias names are not copied on click. Hovering an ID or alias shows its creation date as a tooltip (not shown on touch devices). The sidebar lists every group as a navigation item with its alias count, preceded by "Усі підрозділи" (the default) and followed by an "Додати підрозділ" button; selecting a group filters both display modes to that group, and the selected group can be renamed from the page heading. "Історія змін" is placed at the bottom of the sidebar, separated from the group list. The "Додати" button above the list adds an alias (in Identifier → Aliases mode with an ID selected, it links an existing or new alias to that ID); each alias row has a compact "+" button next to its menu that opens the "Додати ID" dialog with a single ID input. An entered value that already exists is reused; if it is already linked to that alias, or is empty, the error is shown inside the dialog. Validation and Firebase errors from the group, alias, add-ID and add-alias-to-ID dialogs are shown inside the dialog (messages in `web/js/operation-errors.mjs`); the dialog stays open with the entered values, and it closes with the message cleared after a successful save. If a new alias is created but linking it to the ID fails, the dialog stays open with that alias selected so a retry only adds the link. The main area contains a full-width relationship list with contextual menus and dialogs, and the app has light and dark themes. The selected theme is saved in local storage; first visits follow the system preference. Identifiers can be reused across aliases and unlinked without deleting the global identifier. Identifier values are stored as exact strings. Their document IDs are lowercase SHA-256 hex digests of the UTF-8 value; link IDs are SHA-256 digests of the UTF-8 string `${aliasId}\0${identifierId}`. Other clients must use the same algorithm to share records. Names are trimmed and checked case-insensitively within their required scope. Duplicate name checks read existing documents before writing, so concurrent clients can still race because the schema has no unique-name index. Firebase Auth, guarded initialization, and the responsive interface remain in place. Firebase authentication and Firestore connectivity have not been verified against a real project.

Groups, aliases, and global identifiers cannot be deleted. A user can remove an alias-identifier relationship; this deletes only the link document and intentionally leaves the identifier record available for reuse. There is no automatic cleanup of unused identifiers.

## Requirements

- Modern web browser with ES module support.
- Firebase project with Email/Password Authentication enabled.
- Cloud Firestore database.
- A local HTTP server; do not open `index.html` with `file://`.

## Firebase Setup

The Firebase web app configuration is in `web/js/firebase-config.mjs`, except the Web API key. The key is kept in `web/js/firebase-api-key.mjs`, which is listed in `.gitignore` and must not be committed. To set it up, copy `web/js/firebase-api-key.example.mjs` to `web/js/firebase-api-key.mjs` and set `API_KEY` to the Web API key from Firebase Console → Project settings → General → Your apps. If the file is missing or `API_KEY` is empty, the app shows "Не знайдено ключ API_KEY"; if the key does not match the Firebase Web API key format (`AIza` followed by 35 characters), it shows an invalid-format error naming the file. In either case, and when other configuration values are placeholders, the app keeps both login and application views hidden. The Web API key is visible to every browser that loads the app, so access is protected by Firestore Security Rules and by restricting the key (HTTP referrers and allowed APIs) in Google Cloud Console, not by hiding it. Firestore reads and writes also stop with a configuration error before any Firestore operation. The web app configuration is not a service account credential. Never add Firebase Admin credentials or private keys to this client application.

Users sign in with a login and password; see «Користувачі та вхід» below for how accounts are created. Public registration is not provided. `firebase.json` points Firebase CLI to `firestore.rules`. The rules require authentication, validate fields and timestamps for groups, aliases, identifiers, links, and audit events, and check alias/group and link/record references. Audit events can be read and created by authenticated users when the actor matches the authenticated UID; updates and deletes are denied. Deletes are denied for groups, aliases, and identifiers; authenticated users can delete relationship documents only. Rules deployment and real-project behavior have not been verified.

## Синхронізація даних між користувачами

Після входу застосунок підписується через Firestore `onSnapshot` на колекції `groups`, `aliases`, `identifiers`, `aliasIdentifierLinks` і `auditEvents` (`web/js/workspace-sync.mjs`, `subscribeToCollection` у `web/js/data.js`). Зміни інших користувачів з'являються без перезавантаження сторінки в обох режимах перегляду, у списку підрозділів та в історії змін; пошук, фільтр за підрозділом, вибраний запис і відкриті діалоги зберігаються.

- Одна підписка на колекцію на сеанс: повторна ініціалізація спершу закриває попередні підписки; підписка, що завершилася вже після виходу, одразу закривається.
- Під час виходу всі підписки закриваються до `signOut` (`web/js/auth-session.mjs`). Після виходу локально очищається все, що належало сесії: дані колекцій, вибраний підрозділ і рядок, пошук, режим перегляду, відкрита сторінка, діалоги з введеними значеннями й помилками, статуси, логін користувача в інтерфейсі та форма входу. Дані у Firestore не змінюються. Те саме відбувається, якщо вихід або вхід під іншим обліковим записом стався в іншій вкладці.
- Якщо `signOut` завершився помилкою, користувач лишається в системі: підписки відновлюються, а дані, пошук і вибір зберігаються. Результат операції, що завершилася вже після виходу, ігнорується.
- Власні зміни не перечитують дані вручну — вони надходять через ті самі підписки, тож застарілий знімок не може перезаписати новіший. Новий підрозділ вибирається, щойно його знімок надійшов.
- Оновлення кількох колекцій відображаються одним перемальовуванням; якщо відкрито меню «⋯» рядка, список оновлюється після його закриття.
- Перевірки перед записом (унікальність назв, наявність підрозділу) використовують дані з підписок замість повторного читання цілих колекцій через `getDocs`; якщо підписка колекції зупинилася з помилкою, дані для перевірки читаються з Firestore.
- Перемальовується лише та частина сторінки, яка залежить від зміненої колекції, і лише видима сторінка (`web/js/view-model.mjs`): нова подія історії не перебудовує список, зміна зв'язку не перебудовує sidebar, а вибір рядка лише переносить підсвітку.
- Якщо підписку зупинено через помилку доступу чи мережі, у статусі сторінки (або в історії змін для `auditEvents`) з'являється пояснення; показано останні отримані дані, решта колекцій продовжує оновлюватися. Для відновлення перезавантажте сторінку.

## Користувачі та вхід

Застосунок використовує Firebase Authentication з методом **Email/Password**, але користувач вводить лише **логін** і пароль. Клієнт (`web/js/login.mjs`) перетворює логін на службову адресу `логін@analitycmanager.local`: логін `moderator01` відповідає адресі `moderator01@analitycmanager.local`. Окремої системи авторизації немає, Firestore і правила безпеки не змінювалися.

### Правила логіна

- Дозволені символи: латинські літери, цифри, крапка `.`, дефіс `-`, підкреслення `_`; довжина до 64 символів.
- Логін не може починатися чи закінчуватися крапкою або містити дві крапки поспіль.
- Регістр не враховується: `Moderator01` і `moderator01` — той самий логін; у Firebase адреса завжди створюється малими літерами.
- Унікальність гарантує Firebase: два облікові записи з однаковою адресою створити неможливо.
- Логін задається один раз під час створення облікового запису й надалі не змінюється. Застосунок не має функції зміни логіна чи email.
- Повну адресу (з `@`) у формі входу ввести не можна — з'явиться підказка ввести лише логін.

### Створення нового користувача (Firebase Console)

1. Відкрийте Firebase Console → проєкт `analitycmanager` → **Authentication** → **Users** → **Add user**.
2. У полі **Email** введіть службову адресу малими літерами: `логін@analitycmanager.local`, наприклад `moderator01@analitycmanager.local`. Перевірте логін за правилами вище.
3. Задайте пароль (щонайменше 6 символів) і натисніть **Add user**.
4. Передайте користувачу **лише логін** (`moderator01`) і пароль.

Під час створення першого такого користувача переконайтеся, що Console прийняла адресу з доменом `.local`; якщо ні — повідомте розробника, щоб змінити домен у `LOGIN_DOMAIN`.

### Службова адреса не використовується для листів

- Застосунок не надсилає листів: у коді немає скидання пароля, підтвердження email, реєстрації чи входу за посиланням.
- Домен `analitycmanager.local` не має поштової скриньки, тому **не використовуйте в Console дію «Reset password»** для таких користувачів — лист нікуди не дійде.
- Зміну пароля виконує адміністратор через Admin SDK (див. нижче); UID при цьому не змінюється. Не видаляйте й не створюйте користувача заново для зміни пароля — це змінить UID.

### Перехід наявних користувачів

Користувачі, створені раніше зі справжнім email (наприклад, `analityc@gmail.com`), **не зможуть увійти**, доки адміністратор не змінить їхню адресу на службову. Застосунок цього автоматично не робить. Firebase Console не дозволяє редагувати email, тому зміну виконують разовим скриптом Admin SDK, який адміністратор запускає локально. UID, пароль і всі пов'язані дані (події `auditEvents`, де зберігається `actorUid`) залишаються без змін; у старих подіях історії залишиться попередня адреса.

1. Firebase Console → **Project settings** → **Service accounts** → **Generate new private key**. Збережіть файл **поза репозиторієм** і ніколи його не комітьте та не додавайте до вебзастосунку.
2. В окремій тимчасовій теці: `npm install firebase-admin` і створіть `migrate-user.mjs`:

```js
import { readFileSync } from "node:fs";
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const [, , keyPath, currentEmail, login] = process.argv;
const normalized = String(login ?? "").trim().toLowerCase();
if (!/^[a-z0-9._-]{1,64}$/.test(normalized) || /^\.|\.$|\.\./.test(normalized)) {
  throw new Error("Неприпустимий логін");
}
initializeApp({ credential: cert(JSON.parse(readFileSync(keyPath, "utf8"))) });
const auth = getAuth();
const user = await auth.getUserByEmail(currentEmail);
const email = `${normalized}@analitycmanager.local`;
await auth.updateUser(user.uid, { email, emailVerified: false });
console.log(`${currentEmail} → ${email} (UID ${user.uid} не змінено)`);
```

3. Для кожного користувача: `node migrate-user.mjs шлях/до/ключа.json analityc@gmail.com analityc`.
4. Повідомте користувачу його логін; пароль залишається тим самим.
5. Після міграції видаліть ключ або відкличте його в Google Cloud Console (IAM → Service accounts → Keys).

Зміна пароля тим самим способом: `await auth.updateUser(uid, { password: "новий-пароль" })`.

## Історія змін і мова інтерфейсу

Інтерфейс локалізовано українською. Розділ **Історія змін** показує новіші події першими; події показуються повним хронологічним списком без фільтрів. Дата створення ID або псевдоніма показується у підказці при наведенні курсора на його текст. Нові події записуються в `auditEvents` в одній транзакції з відповідною зміною даних. Старі записи не заповнюються вигаданою історією.

Перед використанням запису змін потрібно розгорнути `firestore.rules` у відповідному Firebase-проєкті й перевірити їх там. Розгортання правил не виконується автоматично. Якщо правила ще не містять доступу до `auditEvents`, зміна даних завершується помилкою, щоб не зберігати її без події аудиту. Читання основних даних залишається доступним, а екран історії покаже помилку доступу.

## Firestore Rules Testing

Install development dependencies with `npm install`. Run logic tests with `npm test`, emulator rules tests with `npm run test:rules`, or both with `npm run test:all`. The Firestore Emulator Suite uses the `firestore.rules` file configured in `firebase.json` and the non-production `demo-analitycmanager` project ID. Java 21 or later and Firebase CLI access to download the emulator are required. These tests run locally and do not deploy rules to Firebase production.

## Local Checks

Check JavaScript syntax with `node --check` for each file in `web/js/` and `tests/`. Emulator tests exercise the local rules, but do not verify Firebase connectivity or deployed production rules.

## Running Locally

Serve the repository with an IDE-supported local server or another simple static HTTP server and open `web/index.html` through that server.

## Development Plan

1. Complete and verify the Phase 1 foundation after Firebase configuration is supplied.
2. Implement group, alias, identifier, and alias-identifier link management.
3. Implemented display modes, group filtering, search, and clipboard actions.
4. Complete reliability work, tests, documentation, and Firestore Rules verification.
5. Evaluate the JavaFX client separately after the web application is stable.
