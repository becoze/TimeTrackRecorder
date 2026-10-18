import { ref } from "vue";
import { createMethodSetting } from "./useCreateMethod";

export const GROUP_CREATE_METHOD_KEY = "group_create_method";

const precisionBusy = ref(false);

export function useGroupCreateMethod() {
  return createMethodSetting(GROUP_CREATE_METHOD_KEY, precisionBusy);
}
