/** Export bundle shape — format_version 2 (start_at/end_at UTC). */

export interface ExportActivity {
  uuid: string;
  topic: string;
  colour: string | null;
  start_at: string;
  /** UTC ISO instant or `"open"`. */
  end_at: string;
  note: string | null;
  updated_at: string;
  deleted_at: string | null;
}

export interface ExportCategory {
  uuid: string;
  name: string;
  colour?: string | null;
  /** UUID of parent category. Omit/null = root. */
  parent_uuid?: string | null;
  updated_at: string;
  deleted_at: string | null;
}

export interface ExportTemplate {
  uuid: string;
  colour: string;
  topic: string;
  note: string | null;
  /** Tag uuids in pick order. [] = none. */
  category_uuids: string[];
  updated_at: string;
  deleted_at: string | null;
}

export interface ExportBundle {
  format_version: number;
  exported_at: string;
  activities: ExportActivity[];
  categories: ExportCategory[];
  templates: ExportTemplate[];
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
}
