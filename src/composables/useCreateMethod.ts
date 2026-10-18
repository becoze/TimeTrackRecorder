import { ref, type Ref } from "vue";
import { useSetting } from "./useSetting";

export const CREATE_METHOD_KEY = "create_method";

export type CreateMethod = "draw" | "precision";

function parseMethod(raw: string | null): CreateMethod {
  return raw === "precision" ? "precision" : "draw";
}

/**
 * A create-method setting (Home or the group sandbox) with its Precision flag:
 * true while Precision placement is in progress (Esc should abort, not close editor).
 */
export function createMethodSetting(key: string, precisionBusy: Ref<boolean>) {
  const setting = useSetting<CreateMethod>(key, parseMethod, String);
  return {
    createMethod: setting.value,
    precisionBusy,
    load: setting.load,
    /** Saves; on failure the method reverts and the error is thrown. */
    async setCreateMethod(method: CreateMethod) {
      precisionBusy.value = false;
      await setting.set(method);
    },
  };
}

const precisionBusy = ref(false);

export function useCreateMethod() {
  return createMethodSetting(CREATE_METHOD_KEY, precisionBusy);
}
