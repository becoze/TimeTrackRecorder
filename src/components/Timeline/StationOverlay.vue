<script setup lang="ts">
// The canvas's station controls in its overlay slot (V3.4 T65, contracts CP-29, CP-32): the selected
// row's station menus and the join picker's bubble, as Home and the sandbox both show them.
import JoinBubble from "./JoinBubble.vue";
import StationMenus from "./StationMenus.vue";
import type { DeleteChoice } from "../../composables/deleteActivity";
import type { useCanvasShell } from "../../composables/useCanvasShell";

defineProps<{
  shell: Pick<ReturnType<typeof useCanvasShell<unknown>>, "menus" | "menuPointer" | "joinBubble" | "menuAct" | "menuPick" | "joinTick" | "joinCancel">;
  /** The selected row's colour and topic. */
  colour: string;
  topic: string;
  /** The menus' delete (V3.4 T70): its name, and whether the row is a plan member. */
  deleteLabel: string;
  inPlan?: boolean;
}>();

const emit = defineEmits<{ delete: [choice: DeleteChoice] }>();
</script>

<template>
  <StationMenus
    :view="shell.menus.value"
    :colour="colour"
    :topic="topic"
    :delete-label="deleteLabel"
    :in-plan="inPlan ?? false"
    :pointer="shell.menuPointer.value"
    @act="shell.menuAct"
    @pick="shell.menuPick"
    @delete="emit('delete', $event)"
  />
  <JoinBubble :view="shell.joinBubble.value" @tick="shell.joinTick" @cancel="shell.joinCancel" />
</template>
