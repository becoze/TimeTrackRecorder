import { JUNCTION_EPS } from "../junctionLayout";
import { DOT_RADIUS } from "./metrics";
import type { HitResult, HitSpan, KitHitZone } from "./types";

export function hitTestSpans(
  contentX: number,
  contentY: number,
  spans: HitSpan[],
  opts: {
    showExpand: (id: number) => boolean;
  },
): HitResult | null {
  const junction = hitTestJunction(contentX, contentY, spans);
  if (junction) return junction;

  for (let i = spans.length - 1; i >= 0; i--) {
    const hit = hitTestOneSpan(contentX, contentY, spans[i], opts.showExpand);
    if (hit) return hit;
  }
  return null;
}

function hitTestOneSpan(
  contentX: number,
  contentY: number,
  span: HitSpan,
  showExpand: (id: number) => boolean,
): HitResult | null {
  const { id, isDot, spineX: cx, y0, y1, bodyTop, bodyBot, topic, endHitR } =
    span;
  const labelX = cx + DOT_RADIUS + 8;
  const approxLabelW = Math.max(28, Math.min(220, topic.length * 7.2));

  if (isDot) {
    const dx = contentX - cx;
    const dy = contentY - y0;
    const bodyR = DOT_RADIUS + 6;
    if (dx * dx + dy * dy <= bodyR * bodyR) {
      return { id, zone: "dot" };
    }
    if (
      contentX >= labelX &&
      contentX <= labelX + approxLabelW &&
      Math.abs(contentY - y0) <= 12
    ) {
      return { id, zone: "dot" };
    }
    if (showExpand(id)) {
      const topHy = y0 - DOT_RADIUS - 12;
      const botHy = y0 + DOT_RADIUS + 12;
      if (
        contentX >= cx - 10 &&
        contentX <= cx + 10 &&
        contentY >= topHy - 5 &&
        contentY <= topHy + 5
      ) {
        return { id, zone: "expand-start" };
      }
      if (
        contentX >= cx - 10 &&
        contentX <= cx + 10 &&
        contentY >= botHy - 5 &&
        contentY <= botHy + 5
      ) {
        return { id, zone: "expand-end" };
      }
    }
    return null;
  }

  const h = Math.max(6, bodyBot - bodyTop);
  const spineHitW = DOT_RADIUS + 10;
  const labelRight = labelX + approxLabelW;
  const inSpine =
    contentX >= cx - spineHitW &&
    contentX <= cx + spineHitW &&
    contentY >= bodyTop - DOT_RADIUS - 2 &&
    contentY <= bodyBot + DOT_RADIUS + 2;
  const inLabel =
    contentX >= labelX &&
    contentX <= labelRight &&
    contentY >= bodyTop - 2 &&
    contentY <= bodyTop + Math.min(h + 2, 40);

  if (!inSpine && !inLabel) return null;

  const startHitR = DOT_RADIUS + 6;
  const dStart = (contentX - cx) * (contentX - cx) + (contentY - y0) * (contentY - y0);
  if (dStart <= startHitR * startHitR) {
    return { id, zone: "endpoint-start" };
  }
  const dEnd = (contentX - cx) * (contentX - cx) + (contentY - y1) * (contentY - y1);
  if (dEnd <= endHitR * endHitR) {
    return { id, zone: "endpoint-end" };
  }
  if (inSpine || inLabel) {
    return { id, zone: "body" };
  }
  return null;
}

function hitTestJunction(
  contentX: number,
  contentY: number,
  spans: HitSpan[],
): HitResult | null {
  type Touch = {
    id: number;
    minutes: number;
    y: number;
    cx: number;
    role: "start" | "end" | "dot";
    hitR: number;
  };
  const touches: Touch[] = [];

  for (const span of spans) {
    if (span.isDot) {
      touches.push({
        id: span.id,
        minutes: span.startMinutes,
        y: span.y0,
        cx: span.spineX,
        role: "dot",
        hitR: DOT_RADIUS + 6,
      });
    } else {
      touches.push({
        id: span.id,
        minutes: span.startMinutes,
        y: span.y0,
        cx: span.spineX,
        role: "start",
        hitR: DOT_RADIUS + 6,
      });
      touches.push({
        id: span.id,
        minutes: span.endMinutes,
        y: span.y1,
        cx: span.spineX,
        role: "end",
        hitR: span.endHitR,
      });
    }
  }

  const near: Touch[] = [];
  for (const t of touches) {
    const dx = contentX - t.cx;
    const dy = contentY - t.y;
    if (dx * dx + dy * dy <= t.hitR * t.hitR) near.push(t);
  }
  if (near.length < 2) {
    for (let i = 0; i < touches.length; i++) {
      for (let j = i + 1; j < touches.length; j++) {
        const a = touches[i];
        const b = touches[j];
        if (a.id === b.id) continue;
        if (Math.abs(a.minutes - b.minutes) >= JUNCTION_EPS) continue;
        if (Math.abs(a.cx - b.cx) < 2) continue;
        const y = (a.y + b.y) / 2;
        const x0 = Math.min(a.cx, b.cx);
        const x1 = Math.max(a.cx, b.cx);
        const hitR = DOT_RADIUS + 6;
        if (
          contentY >= y - hitR &&
          contentY <= y + hitR &&
          contentX >= x0 &&
          contentX <= x1
        ) {
          near.push(a, b);
        }
      }
    }
  }
  if (near.length < 2) return null;

  near.sort((a, b) => {
    const da = (contentX - a.cx) ** 2 + (contentY - a.y) ** 2;
    const db = (contentX - b.cx) ** 2 + (contentY - b.y) ** 2;
    return da - db;
  });

  const minutes = near[0].minutes;
  const group = near.filter((t) => Math.abs(t.minutes - minutes) < JUNCTION_EPS);
  const uniqueIds = new Set(group.map((t) => t.id));
  if (uniqueIds.size < 2) return null;

  const cy = group.reduce((s, t) => s + t.y, 0) / group.length;
  const preferEnd = contentY < cy;
  const ending = group.find((t) => t.role === "end");
  const starting = group.find((t) => t.role === "start" || t.role === "dot");

  const zone = (role: Touch["role"]): KitHitZone =>
    role === "end" ? "endpoint-end" : role === "dot" ? "dot" : "endpoint-start";

  if (preferEnd && ending) return { id: ending.id, zone: "endpoint-end" };
  if (!preferEnd && starting) return { id: starting.id, zone: zone(starting.role) };
  const pick = preferEnd
    ? group.find((t) => t.role === "end") ?? group[0]
    : group.find((t) => t.role === "start" || t.role === "dot") ?? group[0];
  return { id: pick.id, zone: zone(pick.role) };
}
