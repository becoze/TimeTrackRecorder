type Save = () => Promise<void>;

/** One editor field. A timed save may keep a typed value, but leaving reads the current field. */
export function pendingFieldSave(save: Save) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancel() {
    clearTimeout(timer);
    timer = undefined;
  }

  function schedule(write = save) {
    cancel();
    timer = setTimeout(() => {
      timer = undefined;
      void write();
    }, 200);
  }

  function flush() {
    if (timer === undefined) return;
    cancel();
    return save();
  }

  return { schedule, flush, cancel };
}
