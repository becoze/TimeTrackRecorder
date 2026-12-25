import { nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from "vue";
import { useSetting } from "../../composables/useSetting";
import { useToasts } from "../../composables/useToasts";
import { errorText } from "../../composables/listStore";
import { useGroupTemplates } from "../../composables/useGroupTemplates";
import type { Template } from "../../lib/models/types";
import { GROUP_IMPORT_DURATION_MIN } from "../../lib/timeline/group";

type Tab = "categories" | "templates" | "groups";
export const lastCollection = useSetting<Tab>("library_tab", raw =>
  raw === "templates" || raw === "groups" ? raw : "categories", String);

export const reopenPlans = ref(false);

const scroll = { categories: 0, templates: 0, groups: 0 };
const selection = { categories: ref<string>(), templates: ref<string>(), groups: ref<string>() };
export const expandedTags = ref<Record<number, boolean>>({});
export let tagForTemplate: number | null = null;
export function seedTemplate(tag: number | null) { tagForTemplate = tag; }

export function libraryError(e: unknown) {
  useToasts().show({ kind: "error", title: "Library could not complete the change", description: errorText(e) });
}

export function useCollection(tab: Tab, scroller: Ref<HTMLElement | null>) {
  const selected = selection[tab];
  const adding = ref(false);
  onMounted(() => {
    if (lastCollection.value.value !== tab) void lastCollection.set(tab).catch(libraryError);
    const top = scroll[tab];
    void nextTick(() => { if (scroller.value) scroller.value.scrollTop = top; });
  });
  onBeforeUnmount(() => { if (scroller.value) scroll[tab] = scroller.value.scrollTop; });
  watch(selected, () => { adding.value = false; });
  function begin() {
    selected.value = undefined;
    void nextTick(() => { adding.value = true; });
  }
  return { selected, adding, begin };
}

export async function newGroup(pomodoro = false, home = false, template?: Template) {
  const store = useGroupTemplates();
  const group = template ? await store.copy(template.topic, [{
    ...template, offset_min: 0, duration_min: template.duration_min ?? GROUP_IMPORT_DURATION_MIN,
    start_col: 0, end_col: 0,
  }]) : await store.create();
  selection.groups.value = group.uuid;
  return {
    name: "library-group-sandbox",
    params: { id: String(group.id) },
    query: { pomodoro: pomodoro ? "1" : undefined, from: home ? "home" : undefined },
  };
}
