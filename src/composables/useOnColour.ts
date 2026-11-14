// Ink or Paper on an activity's colour (V3.4 T59 Q8, Q14): lib/timeline/onColour.ts on the tokens'
// own Paper, read once from the root (no colour written here). Bind the result to the surface's
// `data-on`, beside the `.on-colour` look class.
import { computed } from "vue";
import { readCanvasColours } from "../lib/timeline/canvasKit/colours";
import { onColourOf } from "../lib/timeline/onColour";

let tokens: { paper: string } | null = null;

function readTokens() {
  if (tokens) return tokens;
  const c = typeof document === "undefined" ? null : readCanvasColours();
  if (c) tokens = { paper: c.surface };
  return tokens;
}

export function useOnColour(colour: () => string | null) {
  return computed(() => {
    const t = readTokens();
    return t ? onColourOf(colour(), t.paper) : "ink";
  });
}
