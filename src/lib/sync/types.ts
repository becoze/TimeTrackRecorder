/** Export bundle shape — format_version 6 (UTC instants; activity tags; station columns, V3.4 T62; their slots, T69). */

export interface ExportActivity {
  uuid: string;
  topic: string;
  colour: string | null;
  start_at: string;
  /** UTC ISO instant or `"open"`. */
  end_at: string;
  note: string | null;
  /** Each station's slot (format_version 5, V3.4 T69): -1, 0 or 1, left to right. */
  start_slot: number;
  end_slot: number;
  /** Station columns and the bend (format_version 4, V3.4 T62); null = not placed / the middle. */
  start_col: number | null;
  end_col: number | null;
  turn_min: number | null;
  /** Tag uuids in pick order. [] = none. */
  category_uuids: string[];
  updated_at: string;
  deleted_at: string | null;
}

export interface ExportCategory {
  uuid: string;
  name: string;
  colour: string | null;
  /** UUID of parent category. null = root. */
  parent_uuid: string | null;
  updated_at: string;
  deleted_at: string | null;
}

export interface ExportTemplate {
  duration_min: number | null;
  uuid: string;
  colour: string;
  topic: string;
  note: string | null;
  /** Tag uuids in pick order. [] = none. */
  category_uuids: string[];
  updated_at: string;
  deleted_at: string | null;
}

export interface ExportGroupMember {
  uuid: string;
  colour: string;
  topic: string;
  note: string | null;
  category_uuids: string[];
  offset_min: number;
  duration_min: number;
  /** Station columns and the bend (format_version 4, V3.4 T62); null = not placed / the middle. */
  start_col: number | null;
  end_col: number | null;
  turn_min: number | null;
  /** Each station's slot (format_version 5, V3.4 T69): -1, 0 or 1, left to right. */
  start_slot: number;
  end_slot: number;
}

export interface ExportGroup {
  uuid: string;
  name: string;
  members: ExportGroupMember[];
  updated_at: string;
  deleted_at: string | null;
}

export interface ExportPlanInstance {
  uuid: string;
  name: string;
  /** Group t = 0, UTC ISO. */
  origin_at: string;
  /** Activity uuids in member-list order. */
  member_uuids: string[];
  updated_at: string;
  deleted_at: string | null;
}

export interface ExportBundle {
  format_version: number;
  exported_at: string;
  activities: ExportActivity[];
  categories: ExportCategory[];
  templates: ExportTemplate[];
  group_templates: ExportGroup[];
  plan_instances: ExportPlanInstance[];
}

export type ImportMode = "merge" | "replace";

export interface ImportStats {
  activitiesInserted: number;
  activitiesUpdated: number;
  activitiesSkipped: number;
  categoriesInserted: number;
  categoriesUpdated: number;
  categoriesSkipped: number;
  templatesInserted: number;
  templatesUpdated: number;
  templatesSkipped: number;
  groupsInserted: number;
  groupsUpdated: number;
  groupsSkipped: number;
  plansInserted: number;
  plansUpdated: number;
  plansSkipped: number;
}
