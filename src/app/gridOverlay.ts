// Dev only (V3.2 T25 Q9): Ctrl+Shift+G draws the grid over the window — 16px lines, faint 8px lines
// between — so a screen can be judged against blueprint §3. main.ts loads it only in dev, so it
// never ships. Lines are counted from the window's top-left, as the app's slots are.

/** [line spacing, opacity]: the 8px half-step faint, the 16px module stronger. */
const LAYERS: [number, string][] = [
  [8, "0.12"],
  [16, "0.35"],
];

function layer(step: number, opacity: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "dev-grid-overlay";
  const line = "var(--color-mark) 1px, transparent 1px";
  Object.assign(el.style, {
    position: "fixed",
    inset: "0",
    zIndex: "9999",
    pointerEvents: "none",
    opacity,
    backgroundImage: `linear-gradient(to right, ${line}), linear-gradient(to bottom, ${line})`,
    backgroundSize: `${step}px ${step}px`,
  });
  return el;
}

export function installGridOverlay(): void {
  let shown: HTMLElement[] = [];
  window.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey && e.shiftKey && e.code === "KeyG")) return;
    e.preventDefault();
    if (shown.length > 0) {
      for (const el of shown) el.remove();
      shown = [];
      return;
    }
    shown = LAYERS.map(([step, opacity]) => document.body.appendChild(layer(step, opacity)));
  });
}
