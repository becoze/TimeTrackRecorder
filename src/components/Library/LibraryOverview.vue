<script setup lang="ts">
import { onMounted, ref } from "vue";

const props = defineProps<{ collection: "Tags" | "Templates" | "Groups"; count: number; adding?: boolean; detail?: string }>();
const emit = defineEmits<{ cancel: []; create: [name: string] }>();
const intro = {
  Tags: "Organise activities by subject. Choose a tag to see where you used it or make a template from it.",
  Templates: "Save the details of an activity you repeat. Choose a template to edit it or start a group.",
  Groups: "Prepare a routine to use on Home. Choose a group to preview its timing and activities.",
};
const field = ref<HTMLInputElement>();
const text = ref("");
let done = false;
function finish(cancel = false) {
  if (done) return;
  done = true;
  if (cancel || !text.value.trim()) emit("cancel");
  else emit("create", text.value.trim());
}
onMounted(() => { if (props.adding) field.value?.focus(); });
</script>

<template>
  <section class="panel-layer overview">
    <template v-if="adding">
      <h2>{{ collection === 'Tags' ? 'New tag' : 'New template' }}</h2>
      <label>{{ collection === 'Tags' ? 'Name' : 'Topic' }}
        <input ref="field" v-model="text" class="inp" @blur="finish()" @keydown.enter.prevent="finish()" @keydown.esc.prevent="finish(true)" />
      </label>
      <p>Press Enter to continue. Escape discards.</p>
    </template>
    <template v-else>
      <span class="label">Overview</span>
      <h2>{{ count }} {{ count === 1 ? collection.slice(0, -1).toLowerCase() : collection.toLowerCase() }}</h2>
      <p>{{ intro[collection] }}</p>
      <strong v-if="count && detail">{{ detail }}</strong>
      <div v-if="!count" class="actions"><slot /></div>
    </template>
  </section>
</template>

<style scoped src="../../styles/shared/panel.css"></style>
<style scoped>
.overview { padding: var(--u-3); }
.label { color: var(--color-text-muted); font-size: var(--size-label); text-transform: uppercase; font-weight: 700; }
h2 { font-size: var(--size-page); line-height: var(--lh-page); margin: var(--gap) 0; }
p { max-width: 42ch; line-height: var(--lh-prose); color: var(--color-text-muted); }
label, .actions { display: flex; align-items: center; gap: var(--gap); margin-top: var(--pad); }
</style>
