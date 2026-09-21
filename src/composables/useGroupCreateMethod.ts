import { ref, type Ref } from "vue";
import { getSetting, setSetting } from "../lib/db/settings";
import type { CreateMethod } from "./useCreateMethod";

export const GROUP_CREATE_METHOD_KEY = "group_create_method";

export interface GroupCreateMethodStore {
  createMethod: Ref<CreateMethod>;
  precisionBusy: Ref<boolean>;
  loaded: Ref<boolean>;
  load: () => Promise<void>;
  setCreateMethod: (method: CreateMethod) => Promise<void>;
}

let singleton: GroupCreateMethodStore | null = null;

function parseMethod(raw: string | null | undefined): CreateMethod {
  return raw === "precision" ? "precision" : "draw";
}

function createStore(): GroupCreateMethodStore {
  const createMethod = ref<CreateMethod>("draw");
  const precisionBusy = ref(false);
  const loaded = ref(false);

  async function load() {
    try {
      const raw = await getSetting(GROUP_CREATE_METHOD_KEY);
      createMethod.value = parseMethod(raw);
    } catch (e) {
      console.error("Failed to load group_create_method", e);
      createMethod.value = "draw";
    } finally {
      loaded.value = true;
    }
  }

  async function setCreateMethod(method: CreateMethod) {
    createMethod.value = method;
    precisionBusy.value = false;
    try {
      await setSetting(GROUP_CREATE_METHOD_KEY, method);
    } catch (e) {
      console.error("Failed to save group_create_method", e);
    }
  }

  return {
    createMethod,
    precisionBusy,
    loaded,
    load,
    setCreateMethod,
  };
}

export function useGroupCreateMethod(): GroupCreateMethodStore {
  if (!singleton) {
    singleton = createStore();
  }
  return singleton;
}
