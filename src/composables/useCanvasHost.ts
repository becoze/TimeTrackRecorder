// One canvas host for Home and the sandbox (V3.4 T71, MF-83): what both canvases wired in their own
// copies, once. A canvas gets its viewport's elements (`canvasViewport`), builds its shell from them,
// then hands the shell here with its history key: its rows entering and leaving (T70), the undo reveal
// (T63), the Sort and Curve buttons' runner (T66, T67), the attach and the cleanup, and the station
// menus' delete (T70). What a canvas does on its own (its bands, grid, clock, camera, Home's Doing,
// plans and Now cluster, the sandbox's workspace) stays in it, passed in as `beforeAttach`, `start`, `stop`.
import { computed, onMounted, onUnmounted, shallowRef, type Ref } from "vue";
import type { StyleId } from "../lib/timeline/canvasStyles";
import { registerStyles } from "./canvasStyles";
import { showDeleteFailed } from "./deleteToast";
import { onRowPresence, type PresenceChange } from "./rowPresence";
import { useCanvasHistory, type AppliedIds } from "./useCanvasHistory";

/** What `CanvasViewport.vue` exposes: its scroll box and its canvas. */
export interface ViewportElements {
  scrollEl: HTMLElement | null;
  canvasEl: HTMLCanvasElement | null;
}

/** The viewport's elements, for the shell; bind `host` as the `CanvasViewport`'s template ref. */
export function canvasViewport() {
  const host = shallowRef<ViewportElements | null>(null);
  const scrollEl = computed(() => host.value?.scrollEl ?? null);
  const canvasEl = computed(() => host.value?.canvasEl ?? null);
  return { host, scrollEl, canvasEl };
}

/** The part of a canvas shell the host wires. */
export interface HostShell {
  attach: () => void;
  rowsPresence: (change: PresenceChange) => void;
  runStyle: (id: StyleId) => unknown;
  setPreview: (id: StyleId | null) => void;
  stylePreview: Ref<{ id: StyleId } | null>;
}

export interface CanvasHostOptions<C> {
  /** The canvas's history key: Home's, or its group's. */
  historyKey: string;
  /** Which rows an undo or redo names for this canvas. */
  table: keyof AppliedIds;
  /** After an undo, redo or jump on this canvas: show the changed rows (T63 Q20). */
  revealChanged: (ids: number[]) => void;
  /** The selected row, for the station menus' delete. */
  selectedId: () => number | null;
  /** The canvas's delete of a row (its store's action and toast); a failure shows as an error toast. */
  deleteRow: (id: number, choice: C) => Promise<unknown>;
  /** Before the shell attaches (the sandbox resets its camera). */
  beforeAttach?: () => void;
  /** After the shell attaches and its runner registers: the canvas's own start. */
  start: () => void | Promise<void>;
  /** On unmount, after the host's own cleanup. */
  stop?: () => void;
}

/**
 * The host's work without Vue's lifecycle, so it can be tested: the subscriptions start now (at the
 * canvas's setup, as before T71); `mount` attaches and registers, then starts the canvas; `unmount`
 * undoes all of it, then stops the canvas.
 */
export function connectCanvas<C>(shell: HostShell, o: CanvasHostOptions<C>) {
  const stopPresence = onRowPresence(o.historyKey, shell.rowsPresence);
  const stopReveal = useCanvasHistory().onApplied((key, ids) => {
    if (key === o.historyKey) o.revealChanged(ids[o.table]);
  });
  let unregisterStyles: (() => void) | null = null;
  return {
    mount: () => {
      o.beforeAttach?.();
      shell.attach();
      unregisterStyles = registerStyles(o.historyKey, {
        run: (id) => void shell.runStyle(id),
        preview: shell.setPreview,
        previewed: () => shell.stylePreview.value?.id ?? null,
      });
      return o.start();
    },
    unmount: () => {
      unregisterStyles?.();
      stopPresence();
      stopReveal();
      o.stop?.();
    },
    /** The station menus' delete (T70 Q3, Q13): the selected row, by the canvas's action. */
    onMenuDelete: (choice: C) => {
      const id = o.selectedId();
      if (id != null) o.deleteRow(id, choice).catch(showDeleteFailed);
    },
  };
}

/** One canvas's host, for its lifetime. Returns the station menus' delete. */
export function useCanvasHost<C>(shell: HostShell, o: CanvasHostOptions<C>) {
  const host = connectCanvas(shell, o);
  onMounted(host.mount);
  onUnmounted(host.unmount);
  return { onMenuDelete: host.onMenuDelete };
}
