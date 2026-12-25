import { useSetting } from "./useSetting";

export const pomodoroSetting = useSetting("pomodoro_setup", raw => raw ?? "", String);
