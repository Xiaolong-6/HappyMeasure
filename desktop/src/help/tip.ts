/** A non-interactive explanation. Content modules own all domain knowledge. */
export type Tip = {
  title: string;
  body: string;
  detail?: string;
  shortcut?: string;
};

export function hint(
  title: string,
  body: string,
  detail?: string,
  shortcut?: string,
): Tip {
  return { title, body, detail, shortcut };
}

// No wrappers or per-control timers. A label can describe its nested input.
export function tip(value?: Tip) {
  return {
    "data-tip": value?.title,
    "data-help": value?.body,
    "data-detail": value?.detail,
    "data-shortcut": value?.shortcut,
  };
}

export function readTip(element: HTMLElement): Tip | undefined {
  const { tip: title, help: body, detail, shortcut } = element.dataset;
  if (title && body) return { title, body, detail, shortcut };
}
