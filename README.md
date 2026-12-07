# AnalyticManager

Веб-застосунок для невеликої групи аналітиків: блокноти з позивними, ID та примітками, у стилі Google Keep. Специфікація — [`PROJECT_PROMPT.md`](PROJECT_PROMPT.md), еталон інтерфейсу — [`docs/prototype/index.html`](docs/prototype/index.html).

**Стан:** етап 1 (основа): вхід за логіном, ролі з `config/access`, екран «Немає доступу», шапка, теми, вкладки. Блокноти, журнал, імпорт і експорт — наступні етапи.

## Технології

HTML, CSS і JavaScript (ES modules) без збирача; Firebase Authentication, Cloud Firestore, Firebase Hosting. Firebase Web SDK завантажується з gstatic, версія зафіксована в [`web/js/firebase.js`](web/js/firebase.js). npm потрібен лише для тестів, емуляторів і розгортання.

## Проєкти Firebase

| Середовище | Проєкт | Адреси |
|---|---|---|
| dev | `analyticmanager-dev` | `analyticmanager-dev.web.app`, `localhost` |
| prod | `analyticmanager-2780d` | `analyticmanager-2780d.web.app` |
| емулятори | `demo-analyticmanager` | `localhost/?emulator` |

Застосунок обирає проєкт за адресою сторінки ([`web/js/firebase-projects.mjs`](web/js/firebase-projects.mjs)). З невідомої адреси він показує помилку й не підключається ні до якого проєкту.

### API-ключі

Скопіюйте `web/js/firebase-api-key.example.mjs` у `web/js/firebase-api-key.mjs` і вставте Web API keys обох проєктів (Firebase Console → Project settings → General → Your apps). Файл git-ignored, але потрапляє на хостинг під час розгортання, тому має існувати локально. Веб-ключ Firebase не є секретом: дані захищають вхід і Security Rules. Рекомендовано обмежити кожен ключ у Google Cloud Console → APIs & Services → Credentials адресами свого проєкту.

### Користувачі й ролі

1. Authentication → Users → Add user: email `логін@analyticmanager.local` і пароль. Реєстрації в застосунку немає.
2. Firestore → документ `config/access`:
   ```
   editors: ["nick@analyticmanager.local"]   (array of strings)
   viewers: ["olha@analyticmanager.local"]
   ```
   Адреси — у нижньому регістрі, точно як у Authentication. Документ змінюється лише в консолі; зміна ролі набуває чинності після перезавантаження сторінки.

Користувач без ролі бачить «Немає доступу. Зверніться до адміністратора».

## Розробка

Потрібні Node.js, Java 21+ (для емуляторів) і `npm install`.

```powershell
npm run emulators       # Auth, Firestore і Hosting локально, http://localhost:5000
npm run seed:emulator   # в іншому терміналі: тестові акаунти й config/access
```

Відкрийте `http://localhost:5000/?emulator`. Тестові акаунти емулятора (пароль `test-password-1`): `editor` (редактор), `viewer` (лише читання), `stranger` (без ролі). Без `?emulator` сторінка на `localhost` працює з dev-проєктом.

## Тести

```powershell
npm test             # чисті модулі (node --test)
npm run test:rules   # Security Rules в емуляторі Firestore
```

## Розгортання

Потрібен `firebase login` під акаунтом з доступом до проєктів. Проєкт завжди вказується явно:

```powershell
npm run deploy:dev
npm run deploy:prod
```

Розгортаються hosting, `firestore.rules` і `firestore.indexes.json`.

## Ручна перевірка етапу 1

- вхід editor, viewer і користувача без ролі; неправильний пароль;
- вихід і повторний вхід під іншим акаунтом (дані попереднього не лишаються);
- перемикання вкладок і теми (вибір зберігається після перезавантаження);
- позначка середовища: «DEV» на dev, «ЕМУЛЯТОР» на емуляторах, без позначки на prod.
