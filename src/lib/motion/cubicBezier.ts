/**
 * A CSS `cubic-bezier(x1, y1, x2, y2)` timing curve as a function (V3.4 T62, shared by the rail's
 * load-in and the line motion): progress x in [0, 1] → eased y. Newton steps first, then bisection
 * to finish where the slope is too flat for Newton.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const sample = (t: number, p1: number, p2: number) => {
    const u = 1 - t;
    return 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t;
  };
  const slope = (t: number, p1: number, p2: number) => {
    const u = 1 - t;
    return 3 * u * u * p1 + 6 * u * t * (p2 - p1) + 3 * t * t * (1 - p2);
  };
  const solveT = (x: number) => {
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sample(t, x1, x2) - x;
      if (Math.abs(err) < 1e-7) return t;
      const d = slope(t, x1, x2);
      if (Math.abs(d) < 1e-6) break;
      t = Math.min(1, Math.max(0, t - err / d));
    }
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 40; i++) {
      const xt = sample(t, x1, x2);
      if (Math.abs(xt - x) < 1e-7) break;
      if (xt < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return t;
  };
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    return sample(solveT(x), y1, y2);
  };
}
