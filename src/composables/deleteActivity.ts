// One delete action for every place that deletes a row (V3.4 T70 Q13): the property editor and the
// station menus on Home, the member pane and the station menus on a group's sandbox. Each runs its
// store's write, which records the undo step, then the toast naming what went. A failure throws: the
// caller shows it once (the editor's and pane's save-error line, the canvas's error toast).
import { useActivities } from "./useActivities";
import { useGroupMembers } from "./useGroupMembers";
import { usePlans } from "./usePlans";
import { showDeleted } from "./deleteToast";

/** A plain activity, or a plan member's bubble choice: only this one, or the whole plan (T57 Q3). */
export type DeleteChoice = "plain" | "one" | "all";

/** Deletes a Home activity: a plan member by its choice, else the activity alone. */
export async function deleteActivity(id: number, choice: DeleteChoice = "plain"): Promise<void> {
  const ao = useActivities().activities.value.find((a) => a.id === id);
  if (!ao) return;
  const plans = usePlans();
  const plan = plans.planOf(id);
  const count = plan ? plans.membersOf(plan.id).length : 0;
  // All three end the same way: rows leave the store, the selection clears.
  if (plan && choice === "all") await plans.deleteAll(plan.id);
  else if (plan) await plans.deleteOne(id);
  else await useActivities().remove(id);
  showDeleted(plan && choice === "all" ? `Plan “${plan.name}” · ${count} activities` : `Activity “${ao.topic}”`);
}

/** Deletes a member of the open group. */
export async function deleteMember(id: number): Promise<void> {
  const members = useGroupMembers();
  const name = members.rows.value.find((m) => m.id === id)?.topic ?? "";
  await members.remove(id);
  showDeleted(`Member “${name}”`);
}
