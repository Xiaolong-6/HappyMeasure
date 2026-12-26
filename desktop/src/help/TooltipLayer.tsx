import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";
import { placement } from "./placement";
import { readTip, type Tip } from "./tip";
import "./tooltip.css";

const hoverMs = 500;
const crossingMs = 140;
const targetFor = (node: EventTarget | null) =>
  node instanceof Element
    ? node.closest<HTMLElement>("[data-tip][data-help]")
    : null;

type OpenTip = {
  anchor: HTMLElement;
  control: HTMLElement;
  host: HTMLElement;
  content: Tip;
};

// One set of capture listeners per WebView. Acquisition and plot redraws
// never schedule a tooltip, and hovering cannot trigger a bench render.
function listen(publish: (next: OpenTip | null) => void) {
  let anchor: HTMLElement | null = null;
  let timer: number | undefined, leaving: number | undefined;
  let keyboard = false;
  const cancel = new AbortController();
  const options = { capture: true, signal: cancel.signal };
  const observer = new MutationObserver((changes) => {
    if (!anchor?.isConnected) close();
    else if (changes.some((record) => record.type === "attributes")) refresh();
  });

  function close() {
    clearTimeout(leaving);
    clearTimeout(timer);
    timer = undefined;
    observer.disconnect();
    if (anchor) publish(null);
    anchor = null;
  }
  function refresh() {
    if (!anchor) return;
    // A native popover is in the top layer. A portal in .app would sit
    // underneath it regardless of z-index, even with a visible trigger.
    const host = anchor.closest<HTMLElement>("[popover], dialog[open], .app");
    const content = readTip(anchor);
    if (
      !host ||
      !content ||
      !anchor.isConnected ||
      !anchor.getClientRects().length ||
      (document.querySelector("dialog[open]") &&
        !anchor.closest("dialog[open]"))
    ) {
      close();
      return;
    }
    const focus = document.activeElement;
    const control =
      focus instanceof HTMLElement && anchor.contains(focus)
        ? focus
        : anchor instanceof HTMLLabelElement
          ? (anchor.control ?? anchor)
          : anchor;
    publish({ anchor, control, host, content });
  }
  function request(next: HTMLElement, focus: boolean, delay = hoverMs) {
    clearTimeout(leaving);
    if (next === anchor && !focus) return;
    close();
    anchor = next;
    const show = () => {
      timer = undefined;
      if (
        !next.isConnected ||
        !(focus
          ? next.contains(document.activeElement)
          : next.matches(":hover"))
      ) {
        close();
        return;
      }
      // Observe only the open trigger and its ancestry. The chart and live
      // readings update independently, sometimes many times per second.
      observer.observe(next, {
        attributes: true,
        attributeFilter: [
          "data-tip",
          "data-help",
          "data-detail",
          "data-shortcut",
        ],
      });
      for (
        let parent = next.parentElement;
        parent;
        parent = parent.parentElement
      ) {
        observer.observe(parent, { childList: true });
      }
      refresh();
    };
    // Give native Tab navigation time to scroll the field into view.
    timer = window.setTimeout(show, focus ? 60 : delay);
  }
  const inPopup = (node: EventTarget | null) =>
    node instanceof Element && node.closest(".hmTooltip");
  document.addEventListener(
    "pointerover",
    (e) => {
      if (e.pointerType === "touch" || e.buttons) return;
      if (inPopup(e.target)) return clearTimeout(leaving);
      const next = targetFor(e.target);
      if (!next) return;
      if (anchor && next !== anchor && timer === undefined) {
        // Crossing another field on the way to a side hint should not
        // immediately remove the content under the pointer.
        clearTimeout(leaving);
        leaving = window.setTimeout(() => {
          if (next.matches(":hover"))
            request(next, false, hoverMs - crossingMs);
          else close();
        }, crossingMs);
      } else request(next, false);
    },
    options,
  );
  document.addEventListener(
    "pointerout",
    (e) => {
      if (!anchor || e.pointerType === "touch") return;
      if (inPopup(e.relatedTarget) || targetFor(e.relatedTarget) === anchor)
        return;
      if (targetFor(e.target) !== anchor && !inPopup(e.target)) return;
      if (timer !== undefined) return close();
      // Allow crossing the short gap to read the popup without flicker.
      clearTimeout(leaving);
      leaving = window.setTimeout(close, crossingMs);
    },
    options,
  );
  document.addEventListener(
    "pointerdown",
    (e) => {
      keyboard = false;
      if (!inPopup(e.target)) close();
    },
    options,
  );
  document.addEventListener(
    "focusin",
    (e) => {
      const next = targetFor(e.target);
      if (keyboard && next) request(next, true);
      else close();
    },
    options,
  );
  document.addEventListener("focusout", close, options);
  // No preventDefault or stopPropagation: Esc retains the existing menu,
  // dialog and emergency Stop semantics. Typing clears field help.
  window.addEventListener(
    "keydown",
    (e) => {
      keyboard = true;
      if (e.key !== "Shift") close();
    },
    options,
  );
  document.addEventListener(
    "scroll",
    (event) => {
      if (timer === undefined && !inPopup(event.target)) close();
    },
    options,
  );
  document.addEventListener("visibilitychange", close, options);
  document.addEventListener("cancel", close, options);
  document.addEventListener(
    "beforetoggle",
    ({ target }) => {
      if (target instanceof HTMLElement && target.contains(anchor)) close();
    },
    options,
  );
  window.addEventListener("blur", close, { signal: cancel.signal });
  window.addEventListener("resize", close, { signal: cancel.signal });
  return () => {
    cancel.abort();
    close();
  };
}

export function TooltipLayer() {
  const [current, set] = useState<OpenTip | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => listen(set), []);
  useLayoutEffect(() => {
    const box = el.current;
    if (!box || !current) return;
    const { host, control, anchor } = current;
    const stop = host
      .closest("dialog[open], .app")
      ?.querySelector<HTMLElement>(
        ".dialogStop, .runActions, .remotePanel .danger",
      );
    const sidebar = anchor.closest(".editor, .monitor, [popover]");
    const previous = control.getAttribute("aria-describedby");
    const described = [previous, id].filter(Boolean).join(" ");
    const position = () => {
      const pos = placement(
        anchor.getBoundingClientRect(),
        box.getBoundingClientRect(),
        {
          width: document.documentElement.clientWidth,
          height: document.documentElement.clientHeight,
        },
        stop?.getBoundingClientRect(),
        sidebar?.getBoundingClientRect(),
      );
      if (!pos) {
        set(null);
        return;
      }
      box.dataset.side = pos.side;
      box.style.setProperty("--pointer", pos.arrow + "px");
      box.style.left = pos.left + "px";
      box.style.top = pos.top + "px";
    };
    position();
    control.setAttribute("aria-describedby", described);
    const resize = new ResizeObserver(position);
    resize.observe(anchor);
    resize.observe(box);
    return () => {
      resize.disconnect();
      if (control.getAttribute("aria-describedby") !== described) return;
      if (previous === null) control.removeAttribute("aria-describedby");
      else control.setAttribute("aria-describedby", previous);
    };
  }, [current, id]);
  if (!current) return null;
  const { title, body, detail, shortcut } = current.content;
  return createPortal(
    <div id={id} role="tooltip" ref={el} className="hmTooltip">
      <div className="hmTipTitle">
        <Info size={15} aria-hidden="true" />
        {title}
      </div>
      <div className="hmTipBody">{body}</div>
      {detail && (
        <div className="hmTipDetail" tabIndex={-1}>
          {detail}
        </div>
      )}
      {shortcut && <div className="hmTipKeys">{shortcut}</div>}
    </div>,
    current.host,
  );
}
