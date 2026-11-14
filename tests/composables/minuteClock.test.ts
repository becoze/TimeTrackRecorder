// The minute clock (V3.4 T59 Q5): it moves at each minute's turn and stops with its scope.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { effectScope } from "vue";
import { useMinuteClock } from "../../src/composables/useMinuteClock";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 8, 15, 10, 0, 40));
});
afterEach(() => vi.useRealTimers());

describe("the minute clock", () => {
  test("moves on at the next minute's turn, then every minute", () => {
    const scope = effectScope();
    const now = scope.run(() => useMinuteClock())!;
    expect(now.value.getMinutes()).toBe(0);
    vi.advanceTimersByTime(19_999);
    expect(now.value.getMinutes()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(now.value.getMinutes()).toBe(1);
    vi.advanceTimersByTime(60_000);
    expect(now.value.getMinutes()).toBe(2);
    scope.stop();
  });

  test("stops with its scope", () => {
    const scope = effectScope();
    const now = scope.run(() => useMinuteClock())!;
    scope.stop();
    vi.advanceTimersByTime(180_000);
    expect(now.value.getMinutes()).toBe(0);
  });
});
