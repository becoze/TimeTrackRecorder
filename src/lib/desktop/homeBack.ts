/**
 * Desktop Home right-click back registry (T11).
 * Handlers return true if they peeled one layer.
 */

export type BackHandler = () => boolean;

let calBack: BackHandler | null = null;
let createAbort: BackHandler | null = null;

export function registerCalBack(handler: BackHandler | null): void {
  calBack = handler;
}

export function registerCreateAbort(handler: BackHandler | null): void {
  createAbort = handler;
}

/** Cal first (day→month / close), then incomplete create. AO dismiss is caller's job. */
export function peelCalOrCreate(): boolean {
  if (calBack?.()) return true;
  if (createAbort?.()) return true;
  return false;
}

/** Topic / note / date-time (and selects) — keep OS context menu. */
export function isHomeTextEditTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], .ProseMirror',
    ),
  );
}
