// The field pickers' shared shell (V3.4 T53 Q12; TimePicker, DatePicker): the motion every picker
// runs as CSS custom properties (widen, part, grow, lean, shake), confirming on a click or Tab
// outside, Enter / Esc, and focus back on the field. Each picker keeps its own value rules and
// what it opens into (wheels, a calendar).
import { computed, nextTick, reactive, ref, type Ref } from "vue";
import { pickerMotionCssVars, pickerSprings, SHAKE_PX, swayFor } from "../lib/motion/pickerMotion";
import { prefersReducedMotion, runSpringFrameLoop, SpringValue } from "../lib/timeline/spring";

/** Rest; the segments parted for typing; the box grown open (the wheels, the calendar). */
export type ShellMode = "rest" | "type" | "open";

/**
 * What can be seen of a picker: the nearest box that clips it (a scrolling pane), else the window.
 * An open picker moves to stay inside it (T52 A1, T53 E1).
 */
export function clippingArea(el: HTMLElement): { top: number; bottom: number; left: number; right: number } {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === "auto" || o === "scroll" || o === "hidden") return p.getBoundingClientRect();
  }
  return { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
}

/** Progress springs (0–1) settle within a thousandth. */
const REST = 0.001;
/** Per mode: widened (open, type), parted (type), grown (open). */
const TARGETS: Record<ShellMode, [number, number, number]> = {
  rest: [0, 0, 0],
  type: [1, 1, 0],
  open: [1, 0, 1],
};

export function usePickerShell<F extends string>(opts: {
  root: Readonly<Ref<HTMLElement | null>>;
  /** The Rest field's button; focus comes back to it. */
  hit: Ref<HTMLElement | null>;
  /** The segments that can shake. */
  fields: readonly F[];
  /** Confirm or cancel the open picker; `refocus` puts focus back on the field. */
  close: (how: "confirm" | "cancel", refocus: boolean) => void;
}) {
  const springs = {
    wide: new SpringValue(0, pickerSprings.split, REST),
    split: new SpringValue(0, pickerSprings.split, REST),
    grow: new SpringValue(0, pickerSprings.grow, REST),
    sway: new SpringValue(0, pickerSprings.sway, REST),
  };
  const shakes = Object.fromEntries(
    opts.fields.map((f) => [f, new SpringValue(0, pickerSprings.shake, REST)]),
  ) as Record<F, SpringValue>;
  const all = [...Object.values(springs), ...Object.values<SpringValue>(shakes)];

  const motion = reactive({ wide: 0, split: 0, grow: 0, sway: 0 });
  const shaken = reactive(Object.fromEntries(opts.fields.map((f) => [f, 0]))) as Record<F, number>;
  const still = ref(prefersReducedMotion());
  const motionVars = pickerMotionCssVars();
  let stopLoop: (() => void) | null = null;

  function write() {
    springs.sway.setTarget(swayFor(springs.split.velocity));
    for (const key of Object.keys(springs) as (keyof typeof springs)[]) motion[key] = springs[key].value;
    for (const f of opts.fields) shaken[f] = shakes[f].value;
  }

  function animate() {
    stopLoop?.();
    stopLoop = null;
    if (!still.value) {
      stopLoop = runSpringFrameLoop(all, write);
      return;
    }
    for (const s of all) s.jump(s.target);
    springs.sway.jump(0);
    write();
  }

  function moveTo(mode: ShellMode) {
    const [wide, split, grow] = TARGETS[mode];
    springs.wide.setTarget(wide);
    springs.split.setTarget(split);
    springs.grow.setTarget(grow);
    animate();
  }

  /** A typed value over range jolts its segment (rare-ui's error shake). */
  function shake(field: F) {
    if (still.value) return;
    shakes[field].jump(SHAKE_PX);
    shakes[field].setTarget(0);
    animate();
  }

  const style = computed<Record<string, string>>(() => ({
    ...motionVars,
    ...(still.value ? { "--icon-morph-ms": "0ms", "--picker-pop-ms": "0ms" } : {}),
    "--wide": String(motion.wide),
    "--split": String(motion.split),
    "--grow": String(motion.grow),
    "--sway": `${motion.sway}px`,
    ...Object.fromEntries(opts.fields.map((f) => [`--shake-${f}`, `${shaken[f]}px`])),
  }));

  // A click or Tab landing outside confirms (T52 Q2b, Q4); one picker is open at a time that way.
  function onDocPointer(e: Event) {
    if (!opts.root.value?.contains(e.target as Node)) opts.close("confirm", false);
  }

  function listen(on: boolean) {
    if (on) {
      document.addEventListener("pointerdown", onDocPointer, true);
      document.addEventListener("focusin", onDocPointer, true);
      return;
    }
    document.removeEventListener("pointerdown", onDocPointer, true);
    document.removeEventListener("focusin", onDocPointer, true);
  }

  /** Opening: read the motion setting afresh and start listening outside. */
  function begin() {
    still.value = prefersReducedMotion();
    listen(true);
  }

  /** Closed: stop listening, fold back to Rest, and refocus the field when asked. */
  function end(refocus: boolean) {
    listen(false);
    moveTo("rest");
    if (refocus) void nextTick(() => opts.hit.value?.focus());
  }

  /** Enter confirms, Esc cancels (and stops there); true when the key was one of them. */
  function onKey(e: KeyboardEvent): boolean {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      opts.close("cancel", true);
      return true;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      opts.close("confirm", true);
      return true;
    }
    return false;
  }

  function stop() {
    stopLoop?.();
    stopLoop = null;
    listen(false);
  }

  return { motion, still, style, moveTo, shake, begin, end, onKey, stop };
}
