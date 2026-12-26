import { cubicBezier } from "./cubicBezier";

const move = cubicBezier(0.42, 0, 0.58, 1);

// Milliseconds from the start. The pointer stays at each station long
// enough to see the button come up before the next movement.
const draw = { press: 240, depart: 960, arrive: 2240, release: 2560 };
const precision = { press: 240, lift: 800, depart: 1440, arrive: 2440, pressEnd: 2640, release: 3200 };

function drawCue(ms: number) {
  if (ms < draw.press) return "Start at 09:00";
  if (ms < draw.depart) return "Press and hold";
  if (ms < draw.release) return "Keep holding and drag";
  return "Release to finish";
}

function precisionCue(ms: number) {
  if (ms < precision.press) return "Start at 09:00";
  if (ms < precision.lift) return "Press to start";
  if (ms < precision.depart) return "Release to set start";
  if (ms < precision.pressEnd) return "Move without holding";
  if (ms < precision.release) return "Press again";
  return "Release to finish";
}

export function createPreviewFrame(method: "draw" | "precision", ms: number) {
  const two = method === "precision";
  const timing = two ? precision : draw;
  if (ms >= timing.release + 880) return null;

  const second = two && ms >= precision.pressEnd;
  const press = second ? precision.pressEnd : timing.press;
  const release = two && !second ? precision.lift : timing.release;
  const held = ms >= press && ms < release;
  const progress = move((ms - timing.depart) / (timing.arrive - timing.depart));
  // A ring contracts on press and expands as the button comes up.
  const pulse = held ? 1 - (ms - press) / 240 : 1 - (ms - release) / 480;
  return {
    cue: two ? precisionCue(ms) : drawCue(ms),
    held, progress,
    start: ms >= timing.press,
    end: ms >= timing.release,
    pulse: ms < press ? 0 : Math.max(0, pulse),
  };
}
