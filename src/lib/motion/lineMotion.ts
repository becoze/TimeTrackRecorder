/**
 * Line motion (V3.4 T62 Q25, B1): a time change not made by dragging (the editor, and later ▲ / ▼,
 * a join, Spread) grows or shrinks the Line along its path, start and end moving from where they
 * were shown to where they are stored. A drag keeps its own spring. One ease-in-out curve and one
 * duration, named here so they can be tuned by hand.
 */
import { cubicBezier } from "./cubicBezier";

/** The curve's control points: CSS `cubic-bezier(0.65, 0, 0.35, 1)`, slow–fast–slow. */
const LINE_EASE_POINTS = [0.65, 0, 0.35, 1] as const;
/** How long a Line takes to grow or shrink, ms. */
const LINE_MOTION_MS = 400;

const lineEase = cubicBezier(...LINE_EASE_POINTS);

export interface Span {
  startAbs: number;
  endAbs: number;
}

export interface SpanTween {
  from: Span;
  to: Span;
  /** When it started, ms (performance.now). */
  t0: number;
}

/** The span `now` ms into a tween, and whether it has arrived. */
export function tweenSpan(tw: SpanTween, now: number): { span: Span; done: boolean } {
  const x = (now - tw.t0) / LINE_MOTION_MS;
  if (x >= 1) return { span: tw.to, done: true };
  const e = lineEase(Math.max(0, x));
  return {
    span: {
      startAbs: tw.from.startAbs + (tw.to.startAbs - tw.from.startAbs) * e,
      endAbs: tw.from.endAbs + (tw.to.endAbs - tw.from.endAbs) * e,
    },
    done: false,
  };
}
