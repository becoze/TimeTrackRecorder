// One block on the grid (V3.2 T25 Q5b): its visible height stretches to 16n − 8, so the block
// after it starts on a 16px line. The maths is lib/layout/grid.ts; this only measures and applies.
// Bound to a template ref: it attaches when the element mounts and stops with the component.
import { onScopeDispose, watch, type Ref } from "vue";
import { stretchToSlot } from "../lib/layout/grid";

export function useGridBlock(el: Readonly<Ref<HTMLElement | null>>): void {
  let observer: ResizeObserver | null = null;
  let frame = 0;

  /** Clear the stretch to read the content's own height, then stretch (T25 CHK-6). */
  function stretch(node: HTMLElement) {
    node.style.minHeight = "";
    node.style.minHeight = `${stretchToSlot(node.getBoundingClientRect().height)}px`;
  }

  function detach() {
    observer?.disconnect();
    observer = null;
    cancelAnimationFrame(frame);
  }

  watch(
    el,
    (node) => {
      detach();
      if (!node) return;
      node.dataset.grid = "block";
      stretch(node);
      // A size written inside the observer's callback is a resize loop; the next frame writes it.
      observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => stretch(node));
      });
      observer.observe(node);
    },
    { immediate: true, flush: "post" },
  );

  onScopeDispose(detach);
}
