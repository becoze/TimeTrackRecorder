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

function emitMarkdown(md: string) {
  if (syncing.value) return;
  if (md === props.modelValue) return;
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
  <div class="ao-note-editor">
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
      class="note-panel note-panel--source input textarea"
      rows="8"
      spellcheck="true"
      placeholder="# Heading&#10;- list item&#10;- [ ] task&#10;> quote&#10;&#10;Plain Markdown source"
      @input="onSourceInput"
    />
  </div>
</template>

<style scoped>
.ao-note-editor {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}

.note-tabs {
  display: flex;
  gap: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  overflow: hidden;
  width: fit-content;
}

.note-tab {
  border: none;
  background: var(--color-bg);
  color: var(--color-text-muted);
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  padding: 5px 10px;
  cursor: pointer;
}

.note-tab + .note-tab {
  border-left: 1px solid var(--color-border);
}

.note-tab.active {
  background: var(--color-surface);
  color: var(--color-text);
}

.note-tab:hover:not(.active) {
  color: var(--color-text);
}

.note-panel--wysiwyg {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  border-radius: var(--radius-sm);
  min-height: 8rem;
  max-height: 18rem;
  overflow: auto;
}

.note-panel--wysiwyg :deep(.tiptap) {
  outline: none;
  padding: var(--space-2) var(--space-3);
  min-height: 7.5rem;
  font-size: 13px;
  line-height: 1.45;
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
  line-height: 1.25;
}

.note-panel--wysiwyg :deep(.ao-note-prose h1) {
  font-size: 1.25rem;
}
.note-panel--wysiwyg :deep(.ao-note-prose h2) {
  font-size: 1.1rem;
}
.note-panel--wysiwyg :deep(.ao-note-prose h3) {
  font-size: 1rem;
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
  font-size: 0.92em;
  background: color-mix(in srgb, var(--color-border) 55%, transparent);
  padding: 0.05em 0.3em;
  border-radius: 2px;
}

.note-panel--wysiwyg :deep(.ao-note-prose pre) {
  font-family: var(--font-mono);
  font-size: 12px;
  background: color-mix(in srgb, var(--color-border) 45%, transparent);
  padding: 0.5rem 0.65rem;
  border-radius: var(--radius-sm);
  overflow-x: auto;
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
  line-height: 1.45;
  font-family: var(--font-mono);
  font-size: 12px;
}

.input {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: var(--radius-sm);
  padding: var(--space-2) var(--space-3);
  font: inherit;
}

.input:focus {
  outline: 2px solid color-mix(in srgb, var(--color-accent) 45%, transparent);
  outline-offset: 1px;
  background: var(--color-surface);
}

.textarea {
  resize: vertical;
}
</style>
