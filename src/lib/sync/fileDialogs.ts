import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { defaultExportFilename, parseExportBundle, stringifyExportBundle } from "./bundle";
import { applyImportBundle, buildExportBundle } from "./exportImport";
import type { ImportMode, ImportStats } from "./types";

export interface ExportResult {
  path: string;
  activityCount: number;
  categoryCount: number;
  templateCount: number;
  groupCount: number;
  limitedMembers: number;
}

export interface ImportResult {
  path: string;
  mode: ImportMode;
  stats: ImportStats;
}

/** Native save dialog → write the export bundle. Cancel → null. */
export async function exportToFile(): Promise<ExportResult | null> {
  const path = await save({
    title: "Export TimeTrack data",
    defaultPath: defaultExportFilename(),
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!path) return null;

  let limitedMembers = 0;
  const bundle = await buildExportBundle(() => { limitedMembers++; });
  await writeTextFile(path, stringifyExportBundle(bundle));
  return {
    path,
    activityCount: bundle.activities.length,
    categoryCount: bundle.categories.length,
    templateCount: bundle.templates.length,
    groupCount: bundle.group_templates.length,
    limitedMembers,
  };
}

/** Native open dialog → parse + merge/replace. Cancel → null. */
export async function importFromFile(
  mode: ImportMode,
): Promise<ImportResult | null> {
  const selected = await open({
    title: mode === "replace" ? "Import (replace)" : "Import (merge)",
    multiple: false,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!selected || Array.isArray(selected)) return null;

  const text = await readTextFile(selected);
  const bundle = parseExportBundle(text);
  const stats = await applyImportBundle(bundle, mode);
  return { path: selected, mode, stats };
}
