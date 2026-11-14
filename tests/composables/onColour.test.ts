// Ink or Paper on an activity's colour, from the tokens (V3.4 T59 Q8).
import { afterEach, describe, expect, test, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

async function load(tokens: Record<string, string>) {
  vi.resetModules();
  vi.stubGlobal("document", { documentElement: {}, createElement: () => ({}) });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (k: string) => tokens[k] ?? "#888888" }));
  return (await import("../../src/composables/useOnColour")).useOnColour;
}

describe("useOnColour", () => {
  test("reads Ink and Paper from the tokens and picks by contrast", async () => {
    const useOnColour = await load({ "--color-text": "#1a1a18", "--color-surface": "#f4f1ea" });
    expect(useOnColour(() => "#4E4E4E").value).toBe("paper");
    expect(useOnColour(() => "#F7D550").value).toBe("ink");
    expect(useOnColour(() => null).value).toBe("ink");
  });

  test("before the styles apply (a token empty) it says Ink", async () => {
    const useOnColour = await load({ "--color-text": "" });
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
    expect(useOnColour(() => "#4E4E4E").value).toBe("ink");
  });
});
