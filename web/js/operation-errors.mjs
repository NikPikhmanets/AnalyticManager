// User-facing messages for failed Firestore operations.
const FIREBASE_MESSAGES = Object.freeze({
  "permission-denied": "Доступ заборонено. Перевірте обліковий запис і правила Firestore.",
  "unauthenticated": "Сеанс завершився. Увійдіть знову й повторіть спробу.",
  "unavailable": "Не вдалося з’єднатися з Firestore. Перевірте інтернет і повторіть спробу.",
  "network-request-failed": "Не вдалося з’єднатися з Firestore. Перевірте інтернет і повторіть спробу.",
  "deadline-exceeded": "Сервер не відповів вчасно. Перевірте інтернет і повторіть спробу.",
  "aborted": "Дані щойно змінив інший користувач. Повторіть спробу.",
  "resource-exhausted": "Перевищено ліміт запитів до Firestore. Зачекайте й повторіть спробу."
});

export function getOperationErrorMessage(error, action) {
  // Validation errors (data/*) and the configuration guard carry their own text.
  if (error?.code?.startsWith("data/") || error?.code === "firebase/not-configured") return error.message;
  return FIREBASE_MESSAGES[error?.code]
    ?? `Не вдалося виконати дію «${action}». Перевірте з’єднання та повторіть спробу.`;
}

// Messages for a failed live subscription (onSnapshot). Firestore stops a listener after an error,
// so the data shown is the last state received.
export function getSyncErrorMessage(error) {
  switch (error?.code) {
    case "permission-denied":
      return "Немає доступу до даних. Перевірте обліковий запис і правила Firestore.";
    case "unauthenticated":
      return "Сеанс завершився. Увійдіть знову, щоб отримувати оновлення.";
    case "unavailable":
    case "network-request-failed":
    case "deadline-exceeded":
      return "Втрачено з’єднання з Firestore. Показано останні отримані дані — перезавантажте сторінку, коли з’єднання відновиться.";
    case "firebase/not-configured":
      return error.message;
    default:
      return "Не вдалося отримати оновлення даних. Показано останні отримані дані — перезавантажте сторінку.";
  }
}
