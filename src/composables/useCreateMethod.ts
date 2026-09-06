import { ref, type Ref } from "vue";
import { getSetting, setSetting } from "../lib/db/settings";

export const CREATE_METHOD_KEY = "create_method";

export type CreateMethod = "draw" | "precision";

export interface CreateMethodStore {
  createMethod: Ref<CreateMethod>;
  /** True while Precision placement is in progress (Esc should abort, not close editor). */
  precisionBusy: Ref<boolean>;
  loaded: Ref<boolean>;
  load: () => Promise<void>;
  setCreateMethod: (method: CreateMethod) => Promise<void>;
}

let singleton: CreateMethodStore | null = null;

function parseMethod(raw: string | null | undefined): CreateMethod {
  return raw === "precision" ? "precision" : "draw";
}

function createStore(): CreateMethodStore {
  const createMethod = ref<CreateMethod>("draw");
  const precisionBusy = ref(false);
  const loaded = ref(false);

  async function load() {
    try {
      const raw = await getSetting(CREATE_METHOD_KEY);
      createMethod.value = parseMethod(raw);
    } catch (e) {
      console.error("Failed to load create_method", e);
      createMethod.value = "draw";
    } finally {
      loaded.value = true;
    }
  }

  async function setCreateMethod(method: CreateMethod) {
    createMethod.value = method;
    precisionBusy.value = false;
    try {
      await setSetting(CREATE_METHOD_KEY, method);
    } catch (e) {
      console.error("Failed to save create_method", e);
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

export function useCreateMethod(): CreateMethodStore {
  if (!singleton) {
    singleton = createStore();
  }
  return singleton;
}
