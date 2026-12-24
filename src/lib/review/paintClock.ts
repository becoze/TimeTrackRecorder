import { canvasFont } from "../timeline/canvasKit/font";
import { formatMinutesToTime } from "../timeline/timeMath";
import type { ClockSkin } from "./clockSkin";

const tokens = {
  ink: "--color-text", paper: "--color-surface", red: "--color-mark", muted: "--color-text-muted",
  type: "--clock-type",
  flap: "--clock-flap",
  seam: "--clock-seam",
  inactive: "--clock-inactive",
  tide: "--clock-tide",
  swell: "--clock-swell",
  wave: "--clock-wave",
  teal: "--clock-teal",
  sun: "--clock-sun",
  needle: "--clock-needle",
  space: "--clock-space",
  orbitLine: "--clock-orbit-line",
  star: "--clock-star",
  planet: "--clock-planet",
  amber: "--clock-amber",
  display: "--clock-display",
  edge: "--clock-edge",
  dim: "--clock-dim",
  vent: "--clock-vent",
  ventSmall: "--clock-vent-small",
  vinyl: "--clock-vinyl",
  groove: "--clock-groove",
  ridge: "--clock-ridge",
  glint: "--clock-glint",
  label: "--clock-label",
  labelRing: "--clock-label-ring",
  labelMark: "--clock-label-mark",
  spindle: "--clock-spindle",
  arm: "--clock-arm",
  armEdge: "--clock-arm-edge",
};

type Colours = Record<keyof typeof tokens, string>;
export function clockColours(style: CSSStyleDeclaration): Colours {
  const result = {} as Colours;
  for (const key of Object.keys(tokens) as (keyof Colours)[]) {
    result[key] = style.getPropertyValue(tokens[key]).trim();
  }
  return result;
}

// The artwork is 240 units square, centred at zero. The outer activity tracks
// are separate, focusable controls. Drawing the face never changes their hit areas.
type Context = CanvasRenderingContext2D;
type Dial = ReturnType<typeof tools>;
type Face = (d: Dial, minute: number | null) => void;

function tools(ctx: Context, c: Colours, compact: boolean) {
  function circle(x: number, y: number, r: number, fill: string, stroke = "", width = 1) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  }
  function line(x: number, y: number, endX: number, endY: number, colour: string, width: number) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(endX, endY);
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function fill(path: string, colour: string) {
    ctx.fillStyle = colour;
    ctx.fill(new Path2D(path));
  }
  function rotate(angle: number, draw: () => void) {
    ctx.save();
    ctx.rotate(angle * Math.PI / 180);
    draw();
    ctx.restore();
  }
  function around(count: number, draw: (index: number) => void) {
    for (let i = 0; i < count; i++) rotate(i * 360 / count, () => draw(i));
  }
  function type(label: string, size: number, colour: string, limit: number, x = 0, y = 0) {
    ctx.font = canvasFont(size, 700);
    ctx.fillStyle = colour;
    ctx.fillText(label, x, y + size * 0.36, limit);
  }
  return { ctx, c, compact, circle, line, fill, rotate, around, type };
}

function original(d: Dial, minute: number | null) {
  const { ctx, c, compact, around, rotate, line, circle, fill, type } = d;
  around(60, i => {
    const major = i % 5 === 0;
    if (!major && compact) return;
    const normal = major ? 9 : 4;
    const length = i % 15 === 0 ? 12 : normal;
    line(0, -88, 0, length - 88, major ? c.ink : c.muted, major ? 3.6 : 1.55);
  });
  if (minute !== null) {
    rotate(minute / 4, () => {
      line(0, -35, 0, -113, c.paper, 5.4);
      line(0, -35, 0, -113, c.red, 2.8);
      circle(0, -81, 6.5, c.red, c.paper, 2);
      fill("M-5.6 9 L-4.4 -36 H4.4 L5.6 9 Z", c.red);
    });
  }
  if (!compact) {
    const labels = ["00", "06", "12", "18"];
    around(4, i => {
      ctx.translate(0, -60);
      rotate(-90 * i, () => {
        ctx.fillStyle = c.paper;
        ctx.fillRect(-12, -8, 24, 16);
        type(labels[i], 16, c.ink, 22);
      });
    });
  }
  if (minute === null) return;
  rotate((minute % 60) * 6, () => {
    line(0, 9, 0, -45, c.paper, 7);
    line(0, 9, 0, -45, c.ink, compact ? 6 : 4.9);
  });
  circle(0, 0, 7, c.ink);
  circle(0, 0, 3.1, c.red, c.paper, 1.3);
}

function flip(d: Dial, minute: number | null) {
  const { ctx, c, circle, line, fill, type } = d;
  const parts = minute === null ? null : formatMinutesToTime(minute).split(":");
  for (const x of [-45, 45]) {
    ctx.save();
    ctx.translate(x, 0);
    ctx.beginPath();
    ctx.roundRect(-38, -43, 76, 86, 10);
    ctx.fillStyle = c.ink;
    ctx.fill();
    fill("M-38 -1V-33 Q-38 -43 -28 -43 H28 Q38 -43 38 -33 V-1 Z", c.flap);
    line(-36, 0, 36, 0, c.seam, 1.8);
    fill("M-38 -3a3 3 0 0 1 0 6Z M38 -3a3 3 0 0 0 0 6Z", c.paper);
    // Paint the numerals last so a split never cuts through the reading.
    if (parts) {
      const pair = parts[x < 0 ? 0 : 1];
      type(pair[0], 53, c.type, 33, -16, -0.7);
      type(pair[1], 53, c.type, 33, 16, -0.7);
    } else {
      line(-24, 0, -7, 0, c.inactive, 4);
      line(7, 0, 24, 0, c.inactive, 4);
    }
    ctx.restore();
  }
  if (parts) for (const y of [-10, 10]) circle(0, y, 3.35, c.ink);
}

function tide(d: Dial, minute: number | null) {
  const { c, compact, fill, circle, line, rotate, around } = d;
  circle(0, 0, 88, c.tide);
  fill("M-88 0C-48 40 -3 -43 42 -12 Q66 5 88 0 A88 88 0 0 1 -88 0Z", c.swell);
  fill("M-81 34.4C-46 5 -7 -7 35 18 Q56 32 84.9 23 A88 88 0 0 1 -81 34.4Z", c.wave);
  const major = compact ? 4.3 : 2.8;
  const minor = compact ? 2.6 : 1.3;
  const quarter = compact ? 3 : 6;
  around(quarter * 4, i => circle(0, -78, i % quarter === 0 ? major : minor, c.teal));
  if (minute === null) return;
  rotate(minute / 4, () => {
    line(0, 0, 0, -71, c.type, 8.5);
    line(0, 0, 0, -71, c.needle, 4.5);
    circle(0, -72, 11.5, c.sun, c.type, 3.5);
  });
  rotate((minute % 60) * 6, () => {
    line(0, 0, 0, -48, c.type, 10);
    line(0, 0, 0, -48, c.teal, 6.5);
  });
  circle(0, 0, 7.8, c.teal, c.type, 2.4);
  circle(0, 0, 2.8, c.type);
}

function orbit(d: Dial, minute: number | null) {
  const { ctx, c, compact, circle, rotate, type, around } = d;
  circle(0, 0, 91, c.space);
  if (compact) around(4, () => circle(0, -88, 3.2, c.type));
  else around(24, i => circle(0, -88, i % 6 ? 1.3 : 2.1, c.star));
  function track(angle: number, radius: number, colour: string, weight: number, marker: number) {
    circle(0, 0, radius, "", c.orbitLine, weight);
    if (minute === null) return;
    ctx.beginPath();
    ctx.arc(0, 0, radius, -Math.PI / 2, (angle - 90) * Math.PI / 180);
    ctx.strokeStyle = colour;
    ctx.stroke();
    rotate(angle, () => circle(0, -radius, marker, colour, c.space, 2));
  }
  const t = minute ?? 0;
  track(t / 4, 77, c.planet, 3.6, 8.8);
  track((t % 60) * 6, 58, c.type, 2.5, 5.9);
  if (minute !== null) type(formatMinutesToTime(minute), 32, c.type, 92);
  else if (!compact) {
    type("00", 14, c.type, 20, 0, -42);
    type("06", 14, c.type, 20, 42, 0);
    type("12", 14, c.type, 20, 0, 42);
    type("18", 14, c.type, 20, -42, 0);
  }
}

const pixels = [
  ["01110","10001","10011","10101","11001","10001","01110"],
  ["00100","01100","10100","00100","00100","00100","11111"],
  ["01110","10001","00001","00010","00100","01000","11111"],
  ["11110","00001","00001","01110","00001","00001","11110"],
  ["00010","00110","01010","10010","11111","00010","00010"],
  ["11111","10000","10000","11110","00001","10001","01110"],
  ["00110","01000","10000","11110","10001","10001","01110"],
  ["11111","00001","00010","00100","01000","01000","01000"],
  ["01110","10001","10001","01110","10001","10001","01110"],
  ["01110","10001","10001","01111","00001","00010","01100"]
];

function dotMatrix(d: Dial, minute: number | null) {
  const { c, compact, circle, type } = d;
  circle(0, 0, 91, c.display);
  if (compact) {
    if (minute === null) return;
    for (const y of [-51, 51]) for (let i = -4; i <= 4; i++) circle(i * 9, y, 3, c.ventSmall);
    type(formatMinutesToTime(minute), 48, c.amber, 139);
    return;
  }
  circle(0, 0, 86, "", c.edge, 1.4);
  for (const y of [-64, -54, 54, 64]) for (let i = -5; i <= 5; i++) circle(i * 7, y, 1.85, c.vent);
  if (minute === null) return;
  const digits = formatMinutesToTime(minute).replace(":", "");
  const pitch = 6.6;
  [-12, -6, 2, 8].forEach((start, i) => {
    pixels[Number(digits[i])].forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const lit = row[x] === "1";
        circle((start + x) * pitch, (y - 3) * pitch, lit ? 2.82 : 2.45, lit ? c.amber : c.dim);
      }
    });
  });
  for (const y of [-1.6, 1.6]) circle(0, pitch * y, 3.1, c.amber);
}

function turntable(d: Dial, minute: number | null) {
  const { ctx, c, compact, circle, rotate, type } = d;
  circle(0, 0, 91, c.vinyl);
  if (compact) {
    circle(0, 0, 67, c.label);
    circle(0, 0, 79, "", c.ridge, 2);
    rotate(-10, () => {
      ctx.strokeStyle = c.type;
      ctx.lineWidth = 5;
      ctx.stroke(new Path2D("M48 -61 Q80 -40 78 6"));
      circle(48, -61, 9, c.type, c.vinyl, 2);
      circle(48, -61, 4, c.vinyl);
      ctx.fillStyle = c.type;
      ctx.fillRect(73, 0, 10, 16);
    });
  } else {
    grooves(d);
    pickup(d, minute);
  }
  if (minute === null) circle(0, 0, 5, c.vinyl);
  else type(formatMinutesToTime(minute), compact ? 43 : 29, c.type, compact ? 121 : 80);
}

function grooves({ ctx, c, circle }: Dial) {
  for (let i = 0; i < 10; i++) circle(0, 0, 47 + 4 * i, "", i % 3 ? c.groove : c.ridge, 0.95);
  for (let i = 0; i < 9; i++) {
    for (const angle of [0, Math.PI]) {
      ctx.beginPath();
      ctx.arc(0, 0, 48 + 4 * i, angle - 0.59, angle - 0.09);
      ctx.strokeStyle = c.glint;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
  circle(0, 0, 46, c.label);
  circle(0, 0, 42, "", c.labelRing);
  for (const middle of [-Math.PI / 2, Math.PI / 2]) {
    ctx.beginPath();
    ctx.arc(0, 0, 34, middle - 0.44, middle + 0.44);
    ctx.strokeStyle = c.labelMark;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}

function pickup({ ctx, c, circle, rotate }: Dial, minute: number | null) {
  ctx.save();
  ctx.translate(57, -52);
  rotate((minute ?? 0) / 120, () => {
    const arm = new Path2D("M0 0L16 46 8 73");
    ctx.strokeStyle = c.armEdge;
    ctx.lineWidth = 9;
    ctx.stroke(arm);
    ctx.strokeStyle = c.arm;
    ctx.lineWidth = 5;
    ctx.stroke(arm);
    circle(0, 0, 11, c.spindle, c.vinyl, 2);
    circle(0, 0, 4, c.vinyl);
    ctx.translate(8, 73);
    rotate(19, () => {
      ctx.fillStyle = c.type;
      ctx.fillRect(-6, -9, 12, 23);
      ctx.strokeStyle = c.vinyl;
      ctx.lineWidth = 1.8;
      ctx.strokeRect(-6, -9, 12, 23);
      ctx.fillStyle = c.label;
      ctx.fillRect(-6, 7, 12, 6);
    });
  });
  ctx.restore();
}

const faces: Record<ClockSkin, Face> = {
  Original: original, Flip: flip, Tide: tide, Orbit: orbit, "Dot Matrix": dotMatrix, Turntable: turntable,
};

export function paintClock(ctx: Context, skin: ClockSkin, minute: number | null, compact: boolean, colours: Colours) {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.textAlign = "center";
  faces[skin](tools(ctx, colours, compact), minute);
  ctx.restore();
}
