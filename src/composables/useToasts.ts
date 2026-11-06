// One toast stack for the whole app (V3.2 T50, contract CP-13): any page or store posts a message;
// ToastHost (mounted once in AppShell) shows it at the top centre. Our own build after rare-ui's
// toast (no code copied). A new kind is a row in TOAST_KINDS here, a row in ToastHost's look table
// and a glyph in ui/iconSet.ts.
import { ref } from "vue";

export type ToastKind = "error" | "info" | "success";

/**
 * What each kind does: when it closes by itself (null = it stays) and how it is announced (an
 * alert interrupts; polite waits, through the stack's live region; T50 CHK-6).
 */
export const TOAST_KINDS: Record<ToastKind, { closeAfterMs: number | null; announce: "alert" | "polite" }> = {
  error: { closeAfterMs: null, announce: "alert" },
  info: { closeAfterMs: 5000, announce: "polite" },
  success: { closeAfterMs: 5000, announce: "polite" },
};

/** Toasts on screen at once; a further one pushes the oldest out. */
export const MAX_TOASTS = 3;

export interface ToastInput {
  /** Posting again with the same id updates that toast in place instead of stacking a copy. */
  id?: string;
  kind: ToastKind;
  title: string;
  description?: string | null;
}

export interface Toast {
  id: string;
  kind: ToastKind;
  title: string;
  description: string | null;
  /** When it first appeared: a newer toast covers an older one as they move (sonner's z order). */
  order: number;
}

/** Newest first. */
const toasts = ref<Toast[]>([]);
const timers = new Map<string, { handle: ReturnType<typeof setTimeout> | null; leftMs: number; startedAt: number }>();
let nextId = 0;
let nextOrder = 0;
let paused = false;
/** The toast under the pointer, and whether keyboard focus is in the stack (ToastHost tells). */
let pointerOn: string | null = null;
let focusInside = false;

function clearTimer(id: string) {
  const t = timers.get(id);
  if (t?.handle) clearTimeout(t.handle);
  timers.delete(id);
}

function runTimer(id: string, leftMs: number) {
  const t = { handle: null as ReturnType<typeof setTimeout> | null, leftMs, startedAt: Date.now() };
  if (!paused) t.handle = setTimeout(() => dismiss(id), leftMs);
  timers.set(id, t);
}

/** (Re)starts the toast's close timer from its kind; a kind that stays has none. */
function armTimer(toast: Toast) {
  clearTimer(toast.id);
  const ms = TOAST_KINDS[toast.kind].closeAfterMs;
  if (ms != null) runTimer(toast.id, ms);
}

/** Shows a toast (or updates the one with the same id) and returns its id. */
function show(input: ToastInput): string {
  const id = input.id ?? `toast-${++nextId}`;
  const at = toasts.value.findIndex((t) => t.id === id);
  const toast: Toast = {
    id,
    kind: input.kind,
    title: input.title,
    description: input.description ?? null,
    order: at >= 0 ? toasts.value[at].order : ++nextOrder,
  };
  if (at >= 0) {
    toasts.value = toasts.value.map((t, i) => (i === at ? toast : t));
  } else {
    const next = [toast, ...toasts.value];
    for (const gone of next.slice(MAX_TOASTS)) clearTimer(gone.id);
    toasts.value = next.slice(0, MAX_TOASTS);
  }
  armTimer(toast);
  settlePause();
  return toast.id;
}

function dismiss(id: string) {
  clearTimer(id);
  toasts.value = toasts.value.filter((t) => t.id !== id);
  settlePause();
}

/**
 * The close timers stop while the pointer is on a toast that is still there, or keyboard focus is
 * in the stack, and run again after. Derived each time either changes, so a toast removed under
 * the pointer (Chromium sends no `pointerleave` then) can't leave the timers stopped (T50 CHK-5).
 */
function settlePause() {
  const want = focusInside || (pointerOn != null && toasts.value.some((t) => t.id === pointerOn));
  if (want) pause();
  else resume();
}

function setPointerOn(id: string | null) {
  pointerOn = id;
  settlePause();
}

function setFocusInside(inside: boolean) {
  focusInside = inside;
  settlePause();
}

function pause() {
  if (paused) return;
  paused = true;
  const now = Date.now();
  for (const t of timers.values()) {
    if (t.handle) clearTimeout(t.handle);
    t.handle = null;
    t.leftMs = Math.max(0, t.leftMs - (now - t.startedAt));
  }
}

function resume() {
  if (!paused) return;
  paused = false;
  for (const [id, t] of [...timers]) runTimer(id, t.leftMs);
}

export function useToasts() {
  return { toasts, show, dismiss, setPointerOn, setFocusInside };
}
