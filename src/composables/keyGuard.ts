// Who owns the keyboard right now (V3.4 T63 R6; shared with the canvas keys, T65): a dialog, an
// open picker or a delete confirm keeps its keys, so undo and the station keys wait.
export function overlayOwnsKeys(): boolean {
  return document.querySelector('[role="dialog"], .picker--raised, .del--open') != null;
}
