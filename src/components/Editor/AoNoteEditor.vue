<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { EditorContent, useEditor } from "@tiptap/vue-3";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Placeholder from "@tiptap/extension-placeholder";
import { Markdown } from "tiptap-markdown";

type NoteTab = "wysiwyg" | "source";

const props = defineProps<{
  modelValue: string;
  /** Fill the height it is given (the property editor's full-page note, V3.4 T59 Q9). */
  fill?: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: string];
}>();

const tab = ref<NoteTab>("wysiwyg");
const sourceText = ref(props.modelValue ?? "");
const syncing = ref(false);

function getMarkdownFromEditor(): string {
  const ed = editor.value;
  if (!ed) return sourceText.value;
  const storage = ed.storage as { markdown?: { getMarkdown?: () => string } };
  return storage.markdown?.getMarkdown?.() ?? "";
}

// Two input events can arrive before Vue echoes the first edit back through the prop.
let lastMarkdown = props.modelValue;

function emitMarkdown(md: string) {
  if (syncing.value) return;
  if (md === props.modelValue && md === lastMarkdown) return;
  lastMarkdown = md;
  emit("update:modelValue", md);
}

const editor = useEditor({
  content: props.modelValue || "",
  extensions: [
    StarterKit.configure({
      // Keep headings 1–3; drop heavier noise.
      heading: { levels: [1, 2, 3] },
    }),
    Link.configure({
      openOnClick: false,
      autolink: true,
      HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Placeholder.configure({
      placeholder: "Write a note…  # heading · - list · - [ ] task · > quote",
    }),
    Markdown.configure({
      html: false,
      tightLists: true,
      bulletListMarker: "-",
      linkify: false,
      breaks: false,
      transformPastedText: true,
      transformCopiedText: true,
    }),
  ],
  editorProps: {
    attributes: {
      class: "ao-note-prose",
      spellcheck: "true",
    },
  },
  onUpdate: ({ editor: ed }) => {
    if (tab.value !== "wysiwyg" || syncing.value) return;
    const storage = ed.storage as { markdown?: { getMarkdown?: () => string } };
    const md = storage.markdown?.getMarkdown?.() ?? "";
    sourceText.value = md;
    emitMarkdown(md);
  },
});

watch(
  () => props.modelValue,
  (v) => {
    const next = v ?? "";
    lastMarkdown = next;
    if (next === sourceText.value) return;
    syncing.value = true;
    sourceText.value = next;
    editor.value?.commands.setContent(next || "", { emitUpdate: false });
    syncing.value = false;
  },
);

function setTab(next: NoteTab) {
  if (next === tab.value) return;
  if (next === "source") {
    const md = getMarkdownFromEditor();
    sourceText.value = md;
    emitMarkdown(md);
  } else {
    syncing.value = true;
    editor.value?.commands.setContent(sourceText.value || "", {
      emitUpdate: false,
    });
    syncing.value = false;
    emitMarkdown(sourceText.value);
  }
  tab.value = next;
}

function onSourceInput() {
  emitMarkdown(sourceText.value);
}

/** Flush markdown from whichever tab is active (call before dismiss). */
function flush(): string {
  if (tab.value === "wysiwyg") {
    const md = getMarkdownFromEditor();
    sourceText.value = md;
    emitMarkdown(md);
    return md;
  }
  emitMarkdown(sourceText.value);
  return sourceText.value;
}

defineExpose({ flush });

onBeforeUnmount(() => {
  editor.value?.destroy();
});

const isWysiwyg = computed(() => tab.value === "wysiwyg");
</script>

<template>
  <div class="ao-note-editor" :class="{ 'ao-note-editor--fill': fill }">
    <div class="note-tabs" role="tablist" aria-label="Note editor mode">
      <button
        type="button"
        role="tab"
        class="note-tab"
        :class="{ active: isWysiwyg }"
        :aria-selected="isWysiwyg"
        @click="setTab('wysiwyg')"
      >
        Write
      </button>
      <button
        type="button"
        role="tab"
        class="note-tab"
        :class="{ active: !isWysiwyg }"
        :aria-selected="!isWysiwyg"
        @click="setTab('source')"
      >
        Source
      </button>
    </div>

    <div v-show="isWysiwyg" class="note-panel note-panel--wysiwyg">
      <EditorContent :editor="editor" />
    </div>

    <textarea
      v-show="!isWysiwyg"
      v-model="sourceText"
      class="note-panel note-panel--source input"
      rows="8"
      spellcheck="true"
      placeholder="# Heading&#10;- list item&#10;- [ ] task&#10;> quote&#10;&#10;Plain Markdown source"
      @input="onSourceInput"
    />
  </div>
</template>

<style scoped src="../../styles/shared/editor.css"></style>

<style scoped>
.ao-note-editor {
  display: flex;
  flex-direction: column;
  gap: var(--u-1);
  min-width: 0;
}

.note-tabs {
  display: flex;
  gap: 0;
  border-radius: var(--radius-control);
  overflow: hidden;
  width: fit-content;
  corner-shape: var(--corner-shape);
}

.note-tab {
  border: none;
  background: var(--color-bg);
  color: var(--color-text-muted);
  font: inherit;
  font-size: var(--size-label);
  font-weight: 700;
  letter-spacing: var(--tracking-label);
  text-transform: uppercase;
  height: var(--control-h);
  padding: 0 var(--u-1);
  cursor: pointer;
  line-height: var(--lh-label);
}

.note-tab + .note-tab {
  border-left: 1px solid var(--color-border);
}

.note-tab.active {
  color: var(--color-text);
  box-shadow: inset 0 -2px 0 var(--color-mark);
}

/* The full-page note: the panels take the height left under the tabs. */
.ao-note-editor--fill {
  height: 100%;
}
.ao-note-editor--fill .note-panel {
  flex: 1;
  min-height: 0;
  max-height: none;
  resize: none;
}

.note-tab:hover:not(.active) {
  color: var(--color-text);
}

.note-panel--wysiwyg {
  background: var(--color-bg);
  min-height: 8rem;
  max-height: 18rem;
  overflow: auto;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}

.note-panel--wysiwyg :deep(.tiptap) {
  outline: none;
  padding: var(--u-1);
  min-height: 7.5rem;
  font-size: var(--size-body);
  line-height: var(--lh-prose);
  color: var(--color-text);
}

.note-panel--wysiwyg :deep(.tiptap p.is-editor-empty:first-child::before) {
  color: var(--color-text-muted);
  content: attr(data-placeholder);
  float: left;
  height: 0;
  pointer-events: none;
}

.note-panel--wysiwyg :deep(.ao-note-prose h1),
.note-panel--wysiwyg :deep(.ao-note-prose h2),
.note-panel--wysiwyg :deep(.ao-note-prose h3) {
  margin: 0.6em 0 0.35em;
  font-weight: 700;
}

.note-panel--wysiwyg :deep(.ao-note-prose h1) {
  font-size: var(--size-section);
  line-height: var(--lh-section);
}
.note-panel--wysiwyg :deep(.ao-note-prose h2) {
  font-size: var(--size-body);
  line-height: var(--lh-body);
}
.note-panel--wysiwyg :deep(.ao-note-prose h3) {
  font-size: var(--size-body);
  line-height: var(--lh-body);
}

.note-panel--wysiwyg :deep(.ao-note-prose p),
.note-panel--wysiwyg :deep(.ao-note-prose ul),
.note-panel--wysiwyg :deep(.ao-note-prose ol),
.note-panel--wysiwyg :deep(.ao-note-prose blockquote),
.note-panel--wysiwyg :deep(.ao-note-prose pre) {
  margin: 0.35em 0;
}

.note-panel--wysiwyg :deep(.ao-note-prose ul),
.note-panel--wysiwyg :deep(.ao-note-prose ol) {
  padding-left: 1.25rem;
}

.note-panel--wysiwyg :deep(.ao-note-prose ul[data-type="taskList"]) {
  list-style: none;
  padding-left: 0.15rem;
}

.note-panel--wysiwyg :deep(.ao-note-prose ul[data-type="taskList"] li) {
  display: flex;
  align-items: flex-start;
  gap: 0.4rem;
}

.note-panel--wysiwyg :deep(.ao-note-prose ul[data-type="taskList"] li > label) {
  flex: 0 0 auto;
  margin-top: 0.15rem;
}

.note-panel--wysiwyg :deep(.ao-note-prose blockquote) {
  border-left: 3px solid var(--color-border);
  padding-left: 0.65rem;
  color: var(--color-text-muted);
}

.note-panel--wysiwyg :deep(.ao-note-prose code) {
  font-family: var(--font-mono);
  font-size: var(--size-body);
  background: color-mix(in srgb, var(--color-border) 55%, transparent);
  padding: 0.05em 0.3em;
  border-radius: 2px;
}

.note-panel--wysiwyg :deep(.ao-note-prose pre) {
  font-family: var(--font-mono);
  font-size: var(--size-body);
  background: color-mix(in srgb, var(--color-border) 45%, transparent);
  padding: 0.5rem 0.65rem;
  border-radius: var(--radius-control);
  overflow-x: auto;
  corner-shape: var(--corner-shape);
}

.note-panel--wysiwyg :deep(.ao-note-prose pre code) {
  background: none;
  padding: 0;
}

.note-panel--wysiwyg :deep(.ao-note-prose hr) {
  border: none;
  border-top: 1px solid var(--color-border);
  margin: 0.75em 0;
}

.note-panel--wysiwyg :deep(.ao-note-prose a) {
  color: var(--color-accent);
}

.note-panel--source {
  width: 100%;
  box-sizing: border-box;
  min-height: 8rem;
  resize: vertical;
  line-height: var(--lh-prose);
  font-family: var(--font-mono);
  font-size: var(--size-body);
}
</style>
