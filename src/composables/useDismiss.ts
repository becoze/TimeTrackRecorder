// One way for a floating thing to be dismissed (V3.4 T57, moved out of ui/PopoverShell.vue): a
// pointer down outside it, or Esc, both caught on the window in the capture phase, before other
// handlers. `stop` also stops Esc there, so an outer Esc (the editor's close) never sees it, as
// DialogShell does. Used by PopoverShell and ui/DeleteButton.vue.

export function useDismiss(opts: {
  /** True for a target that doesn't dismiss: the floating thing and the control that opens it. */
  inside: (target: Element) => boolean;
  /** How it was dismissed: Esc may return focus; a press outside leaves it where it landed. */
  dismiss: (by: "pointer" | "key") => void;
  /** Stop Esc from reaching later handlers. */
  stop?: boolean;
}) {
  function onPointer(e: PointerEvent) {
    const t = e.target;
    if (t instanceof Element && opts.inside(t)) return;
    opts.dismiss("pointer");
  }

  function onKey(e: KeyboardEvent) {
    if (e.key !== "Escape") return;
    e.preventDefault();
    if (opts.stop) e.stopPropagation();
    opts.dismiss("key");
  }

  /** Start or stop listening. */
  function listen(on: boolean) {
    if (on) {
      document.addEventListener("pointerdown", onPointer, true);
      window.addEventListener("keydown", onKey, true);
      return;
    }
    document.removeEventListener("pointerdown", onPointer, true);
    window.removeEventListener("keydown", onKey, true);
  }

  return { listen };
}
