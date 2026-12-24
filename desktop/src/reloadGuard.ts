// Both windows keep session state in the current document. Reload is not a
// close request and bypasses the native stop and unsaved-data review.
export function guardDocument() {
  window.addEventListener(
    "contextmenu",
    (event) => {
      // Keep native cut/copy/paste and spell checking in editable fields.
      const field = event.target;
      if (
        field instanceof HTMLTextAreaElement ||
        (field instanceof HTMLInputElement &&
          [
            "text",
            "search",
            "number",
            "email",
            "tel",
            "url",
            "password",
          ].includes(field.type)) ||
        (field instanceof HTMLElement && field.isContentEditable)
      )
        return;
      event.preventDefault();
    },
    true,
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (
        event.key === "F5" ||
        event.key === "BrowserRefresh" ||
        ((event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          (event.code === "KeyR" || event.key.toLowerCase() === "r"))
      )
        event.preventDefault();
    },
    true,
  );
}
