// The time, moved on at each minute's turn (V3.4 T59 Q5: a running Doing's "NOW" on the property
// editor's line). Stops with the scope that made it.
import { onScopeDispose, ref } from "vue";

export function useMinuteClock() {
  const now = ref(new Date());
  let timer: ReturnType<typeof setTimeout> | null = null;
  const arm = () => {
    timer = setTimeout(() => {
      now.value = new Date();
      arm();
    }, 60_000 - (Date.now() % 60_000));
  };
  arm();
  onScopeDispose(() => {
    if (timer) clearTimeout(timer);
  });
  return now;
}
