import { computed, ref, type Ref } from "vue";
import { useActivities } from "./useActivities";
import { encodeChronologicalSpan } from "../lib/timeline/aoInterval";
import { DOING_END } from "../lib/timeline/doing";
import {
  absoluteY,
  minutesOfDay,
  snapMinutes,
  todayLocal,
} from "../lib/timeline/timeMath";
import type { NowMarkOffset } from "../lib/timeline/nowCluster";

export function useNowCluster(opts: {
  originDate: Ref<string>;
  zoomPercent: Ref<number>;
  viewportHeight: Ref<number>;
  scrollTop: Ref<number>;
  onInvalidate: () => void;
}) {
  const { create } = useActivities();
  const markBusy = ref(false);
  const nowClockTick = ref(0);
  let lineTimer: ReturnType<typeof setInterval> | null = null;
  let clockTimer: ReturnType<typeof setInterval> | null = null;

  const nowViewportY = computed(() => {
    void nowClockTick.value;
    const absY = absoluteY(
      opts.originDate.value,
      todayLocal(),
      minutesOfDay(),
      opts.zoomPercent.value,
      opts.viewportHeight.value,
    );
    return absY - opts.scrollTop.value;
  });

  const clockVisible = computed(() => {
    const y = nowViewportY.value;
    const vh = opts.viewportHeight.value;
    return y >= -40 && y <= vh + 40;
  });

  async function createMarkAtOffset(offsetMinutes: NowMarkOffset) {
    if (markBusy.value) return;
    markBusy.value = true;
    try {
      const date = todayLocal();
      const raw = minutesOfDay() + offsetMinutes;
      const snapped = snapMinutes(raw);
      const encoded = encodeChronologicalSpan(
        date,
        date,
        snapped,
        date,
        snapped,
      );
      await create(encoded); // it enters with its motion (V3.4 T73 Q3)
      opts.onInvalidate();
    } catch (err) {
      console.error("Mark-now create failed", err);
    } finally {
      markBusy.value = false;
    }
  }

  async function createDoingNow() {
    if (markBusy.value) return;
    markBusy.value = true;
    try {
      const now = new Date();
      await create({ start_at: now.toISOString(), end_at: DOING_END }); // it enters with its motion (V3.4 T73 Q3)
      opts.onInvalidate();
    } catch (err) {
      console.error("Doing create failed", err);
    } finally {
      markBusy.value = false;
    }
  }

  function startTicks() {
    nowClockTick.value += 1;
    lineTimer = setInterval(() => opts.onInvalidate(), 30_000);
    clockTimer = setInterval(() => {
      nowClockTick.value += 1;
    }, 1000);
  }

  function stopTicks() {
    if (lineTimer) clearInterval(lineTimer);
    if (clockTimer) clearInterval(clockTimer);
    lineTimer = null;
    clockTimer = null;
  }

  return {
    nowViewportY,
    clockVisible,
    markBusy,
    createMarkAtOffset,
    createDoingNow,
    startTicks,
    stopTicks,
  };
}
