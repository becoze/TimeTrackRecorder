// A spring as a CSS easing (V3.2 T50): runs the app's own SpringValue from 0 to 1, one sample per
// frame, and writes the run as `linear()` points with its duration, so a CSS animation moves
// exactly as the spring would, overshoot included. One spring maths for canvas and CSS.
import { SpringValue, type SpringConfig } from "../timeline/spring";

const FRAME_S = 1 / 60;
/** Settled within a thousandth of the way. */
const REST = 0.001;
/** A spring that never settles still ends here. */
const MAX_FRAMES = 180;

export function springEasing(config: SpringConfig): { easing: string; ms: number } {
  const spring = new SpringValue(0, config, REST);
  spring.setTarget(1);
  const points = [0];
  while (spring.step(FRAME_S) && points.length < MAX_FRAMES) {
    points.push(Math.round(spring.value * 10000) / 10000);
  }
  points.push(1);
  return { easing: `linear(${points.join(", ")})`, ms: Math.round((points.length - 1) * FRAME_S * 1000) };
}
