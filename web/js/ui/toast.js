// Notification with optional "Скасувати" for 6 s; Ctrl+Z outside input fields also undoes (§3.2).
import { isTextField } from "./dom.mjs";

const TOAST_MS = 6000;

export function createToast() {
  const root = document.getElementById("toast");
  const message = document.getElementById("toast-message");
  const undoButton = document.getElementById("toast-undo");
  let undo = null;
  let timer = null;

  function hide() {
    clearTimeout(timer);
    root.classList.remove("on");
    undo = null;
  }

  function runUndo() {
    const action = undo;
    hide();
    action?.();
  }

  function show(text, undoAction = null) {
    undo = undoAction;
    message.textContent = text;
    undoButton.hidden = !undoAction;
    root.classList.add("on");
    clearTimeout(timer);
    timer = setTimeout(hide, TOAST_MS);
  }

  undoButton.addEventListener("click", runUndo);
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && undo && !isTextField(event.target)) {
      event.preventDefault();
      runUndo();
    }
  });

  return { show, hide };
}
