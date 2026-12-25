/** Row types mirroring TTR V2 data-model (V2.2 T03: start_at/end_at UTC). */

export interface ActivityObject {
  id: number;
  uuid: string;
  topic: string;
  /** Pick order. Hydrated from activity_object_categories; not a column. */
  category_ids: number[];
  colour: string | null;
  /** UTC ISO instant (…Z). */
  start_at: string;
  /** UTC ISO instant (…Z), or `"open"` while Doing. Equal start_at = Dot. */
  end_at: string;
  note: string | null;
  parent_id: number | null;
  /** Column of the start station (V3.4 T62); null = not placed yet. */
  start_col: number | null;
  /** Column of the end station; a Dot's equals start_col. Different from start_col = one turn. */
  end_col: number | null;
  /** The bend's place, minutes after the start; null = the middle. */
  turn_min: number | null;
  /** Each station's slot in its column (V3.4 T69): -1 left, 0 the centre, 1 right. */
  start_slot: number;
  end_slot: number;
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
  duration_min?: number | null;
  id: number;
  uuid: string;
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

/** T07 group template (Library). Name only on the group row. */
export interface GroupTemplate {
  id: number;
  uuid: string;
  name: string;
  sort_order: number | null;
  updated_at: string;
  deleted_at: string | null;
}

/** Snapshot member. `duration_min === 0` is a Dot. Columns are stored per station (V3.4 T62). */
export interface GroupTemplateMember {
  id: number;
  uuid: string;
  group_id: number;
  topic: string;
  colour: string;
  note: string | null;
  offset_min: number;
  duration_min: number;
  /** Column of the start station (V3.4 T62); null = not placed yet. */
  start_col: number | null;
  /** Column of the end station; a Dot's equals start_col. Different from start_col = one turn. */
  end_col: number | null;
  /** The bend's place, minutes after the start; null = the middle. */
  turn_min: number | null;
  /** Each station's slot in its column (V3.4 T69): -1 left, 0 the centre, 1 right. */
  start_slot: number;
  end_slot: number;
  sort_order: number | null;
  updated_at: string;
  deleted_at: string | null;
  /** Pick order. Hydrated from group_template_member_categories. */
  category_ids: number[];
}
