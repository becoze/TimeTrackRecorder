import { sliceY, xAtY, type Pt } from "./linePath";

type MemberPath = { spine: number; drawY0: number; drawY1: number; rail?: Pt[]; isDot: boolean };

/** Trace each actual member, leaving unrelated Lines running through the same time untouched. */
export function paintPlanMark(ctx: CanvasRenderingContext2D, geom: MemberPath, ink: string, selected: boolean, lock: boolean) {
  const { spine, drawY0: top, rail } = geom;
  const x = rail ? xAtY(rail, top) : spine;
  ctx.save();
  ctx.globalAlpha *= selected ? 0.95 : 0.55;
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.lineWidth = selected ? 2 : 1.5;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const left = x - 14;
  bracket(ctx, geom, left, selected);
  if (lock) {
    ctx.beginPath();
    ctx.arc(left - 7, top - 2, 3, Math.PI, 2 * Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(left - 12, top - 2, 10, 8, 2);
    ctx.fill();
  }
  ctx.restore();
}

function bracket(ctx: CanvasRenderingContext2D, geom: MemberPath, left: number, selected: boolean) {
  const { spine, drawY0: top, drawY1: bottom, rail, isDot } = geom;
  ctx.beginPath();
  if (isDot) ctx.arc(left + 14, top, 13, 0.7 * Math.PI, 1.3 * Math.PI);
  else {
    ctx.moveTo(left + 4, top);
    ctx.lineTo(left, top);
    const end = selected ? bottom : Math.min(top + 8, bottom);
    if (rail) for (const p of sliceY(rail, top, end)) ctx.lineTo(p.x - 14, p.y);
    const tail = (rail ? xAtY(rail, end) : spine) - 14;
    ctx.lineTo(tail, end);
    if (selected) ctx.lineTo(tail + 4, end);
  }
  ctx.stroke();
}
