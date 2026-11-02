// Canvas test helpers (V3.3 T41): a 2D context that records every call and property set, and
// the design tokens the canvas reads from the root element.
import { vi } from "vitest";

const fmt = (v: unknown): string => {
  if (typeof v === "number") return String(Math.round(v * 100) / 100);
  if (Array.isArray(v)) return `[${v.map(fmt).join(",")}]`;
  if (typeof v === "string") return v;
  return typeof v;
};

/** A 2D context that logs `method(args)` and `prop=value` in call order. */
export function recordingCtx() {
  const log: string[] = [];
  const target: Record<string, unknown> = {
    measureText: (text: string) => ({ width: text.length * 6 }),
    getTransform: () => ({ a: 1 }), // a canvas at scale 1
    createLinearGradient: (...args: number[]) => {
      log.push(`createLinearGradient(${args.map(fmt).join(",")})`);
      return { addColorStop: (at: number, colour: string) => log.push(`addColorStop(${fmt(at)},${colour})`) };
    },
  };
  const ctx = new Proxy(target, {
    get(t, prop: string) {
      if (prop in t) return t[prop];
      return (...args: unknown[]) => {
        log.push(`${prop}(${args.map(fmt).join(",")})`);
      };
    },
    set(_t, prop: string, value: unknown) {
      log.push(`${prop}=${fmt(value)}`);
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, log };
}

/** The colour tokens of tokens.css the canvas uses, as the root would compute them. */
export const TEST_TOKENS: Record<string, string> = {
  "--font-sans": "Inter",
  "--color-bg": "#f4f1ea",
  "--color-surface": "#fbfaf6",
  "--color-border": "#d6d1c4",
  "--color-text": "#1d1c19",
  "--color-text-muted": "#6b675e",
  "--color-accent": "#2b6cb0",
  "--timeline-select": "#da291c",
  "--timeline-now": "#c53030",
  "--timeline-ghost": "#c5cad3",
  "--timeline-axis-bg": "#efece4",
  "--timeline-preview": "#3a3934",
  "--timeline-shadow": "rgba(26, 26, 24, 0.35)",
};

/** Stub `document` and `getComputedStyle` so token reads see `tokens`. */
export function stubTokens(tokens: Record<string, string> = TEST_TOKENS) {
  vi.stubGlobal("document", { documentElement: {} });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (name: string) => tokens[name] ?? "" }));
}
