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
  <section class="panel-layer overview panel-scroll">
    <template v-if="adding">
      <h2>{{ collection === 'Tags' ? 'New tag' : 'New template' }}</h2>
      <label>{{ collection === 'Tags' ? 'Name' : 'Topic' }}
        <input ref="field" v-model="text" class="inp" @blur="finish()" @keydown.enter.prevent="finish()" @keydown.esc.prevent="finish(true)" />
      </label>
      <p>Press Enter to continue. Escape discards.</p>
    </template>
    <template v-else>
      <div class="illustration" aria-hidden="true">
        <div v-if="collection === 'Tags'" class="tree">
          <b>Work</b><span>Focus</span><span>Meetings</span>
        </div>
        <div v-else-if="collection === 'Templates'" class="sample">
          <b>Focus session</b><span>Work</span><span>30 min</span>
        </div>
        <div v-else class="routine">
          <b>Focus</b><b>Break</b><b>Focus</b>
        </div>
      </div>
      <h2>{{ collection }}</h2>
      <p>{{ intro[collection] }}</p>
      <strong v-if="count">{{ count }} {{ count === 1 ? collection.slice(0, -1).toLowerCase() : collection.toLowerCase() }}</strong>
      <strong v-if="count && detail">{{ detail }}</strong>
      <div v-if="!count" class="actions"><slot /></div>
    </template>
  </section>
</template>

<style scoped src="../../styles/shared/panel.css"></style>
<style scoped>
.overview { display: grid; justify-items: center; align-content: safe center; padding: var(--u-3); text-align: center; }
.illustration { padding: var(--u-4) 0; font-size: var(--size-section); max-width: 100%; }
.illustration > div { display: grid; gap: var(--gap); }
.illustration :is(span, b) { padding: var(--gap) var(--pad); background: var(--color-bg); border-radius: var(--radius-control); corner-shape: var(--corner-shape); }
.tree { grid-template-columns: auto auto; position: relative; }
.tree b { grid-column: span 2; justify-self: center; margin-bottom: var(--u-3); background: var(--clock-swell); }
.tree::after { content: ""; position: absolute; top: 50%; left: 25%; right: 25%; height: var(--pad); border: 2px solid var(--color-border); border-bottom: none; }
.sample { grid-template-columns: auto auto; }
.sample b { grid-column: span 2; padding: var(--u-3); background: var(--clock-swell); }
.routine { grid-template-columns: 2fr 1fr 2fr; }
.routine b { background: var(--clock-swell); padding-block: var(--u-3); }
.routine b:nth-child(2) { background: var(--color-bg); }
p { margin: var(--gap) 0 var(--pad); }
strong { font-size: var(--size-body); }
h2 { font-size: var(--size-page); line-height: var(--lh-page); margin: var(--gap) 0; }
p { max-width: 42ch; line-height: var(--lh-prose); color: var(--color-text-muted); }
label, .actions { display: flex; justify-content: center; flex-wrap: wrap; align-items: center; gap: var(--gap); margin-top: var(--pad); }
</style>
