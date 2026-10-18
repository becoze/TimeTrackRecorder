import { useSetting } from "./useSetting";

/** Desktop Settings: right-click back / exit on Home. Default on. */
export const RIGHT_CLICK_EXIT_KEY = "right_click_exit";

function parseOnDefault(raw: string | null): boolean {
  if (raw == null || raw === "") return true;
  if (raw === "off" || raw === "false" || raw === "0") return false;
  return true;
}

export function useRightClickExit() {
  const setting = useSetting(RIGHT_CLICK_EXIT_KEY, parseOnDefault, (on) =>
    on ? "on" : "off",
  );
  return {
    rightClickExit: setting.value,
    load: setting.load,
    /** Saves; on failure the toggle reverts and the error is thrown. */
    setRightClickExit: setting.set,
  };
}
