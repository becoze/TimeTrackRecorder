import { parseClockSkin } from "../lib/review/clockSkin";
import { useSetting } from "./useSetting";

export function useClockSkin() {
  return useSetting("clock_skin", parseClockSkin, String);
}
