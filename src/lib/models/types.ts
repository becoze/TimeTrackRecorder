/** Row types mirroring TTR V2 data-model (V2.2 T03: start_at/end_at UTC). */

export interface ActivityObject {
  id: number;
  uuid: string;
  topic: string;
  category_id: number | null;
  colour: string | null;
  /** UTC ISO instant (…Z). */
  start_at: string;
  /** UTC ISO instant (…Z), or `"open"` while Doing. Equal start_at = Dot. */
  end_at: string;
  note: string | null;
  parent_id: number | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Category {
  id: number;
  uuid: string;
  name: string;
  colour: string | null;
  /** NULL = root. Grandchild legal; fourth tier not (T17). */
  parent_id: number | null;
  /** Sibling order among the same parent. */
  sort_order: number | null;
  updated_at: string;
  deleted_at: string | null;
}

export interface Template {
  id: number;
  uuid: string;
  /** First join tag; copy of template_categories[0]. */
  category_id: number | null;
  /** Pick order. Hydrated from template_categories; not a column. */
  category_ids: number[];
  colour: string;
  topic: string;
  note: string | null;
  /** Flat list order. New rows append. */
  sort_order: number | null;
  updated_at: string;
  deleted_at: string | null;
}

export interface AppSetting {
  key: string;
  value: string;
}

/** T07 group template (Library). Name only on the group row. */
export interface GroupTemplate {
  id: number;
  uuid: string;
  name: string;
  sort_order: number | null;
  updated_at: string;
  deleted_at: string | null;
}

/** Snapshot member. `duration_min === 0` is a Dot. Lanes are packed, not stored. */
export interface GroupTemplateMember {
  id: number;
  uuid: string;
  group_id: number;
  topic: string;
  colour: string;
  note: string | null;
  offset_min: number;
  duration_min: number;
  sort_order: number | null;
  updated_at: string;
  deleted_at: string | null;
  /** Pick order. Hydrated from group_template_member_categories. */
  category_ids: number[];
}
