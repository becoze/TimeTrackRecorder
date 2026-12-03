<script setup lang="ts">
// The canvas's station controls in its overlay slot (V3.4 T65, contracts CP-29, CP-32): the selected
// row's station menus and the join picker's bubble, as Home and the sandbox both show them.
import JoinBubble from "./JoinBubble.vue";
import StationMenus from "./StationMenus.vue";
import type { useCanvasShell } from "../../composables/useCanvasShell";

defineProps<{
  shell: Pick<ReturnType<typeof useCanvasShell<unknown>>, "menus" | "joinBubble" | "menuAct" | "gripDown" | "joinTick" | "joinCancel">;
  /** The selected row's colour and topic. */
  colour: string;
  topic: string;
}>();
</script>

<template>
  <StationMenus :view="shell.menus.value" :colour="colour" :topic="topic" @act="shell.menuAct" @grip="shell.gripDown" />
  <JoinBubble :view="shell.joinBubble.value" @tick="shell.joinTick" @cancel="shell.joinCancel" />
</template>
