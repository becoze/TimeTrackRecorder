import { idOf, type RowRef, type Statement } from "./batch";

/** A table whose rows carry tags in a join table (pick order in `sort_order`). */
export interface TagLink {
  table: string;
  joinTable: string;
  ownerColumn: string;
}

export const ACTIVITY_TAGS: TagLink = {
  table: "activity_objects",
  joinTable: "activity_object_categories",
  ownerColumn: "activity_id",
};
export const TEMPLATE_TAGS: TagLink = {
  table: "templates",
  joinTable: "template_categories",
  ownerColumn: "template_id",
};
export const MEMBER_TAGS: TagLink = {
  table: "group_template_members",
  joinTable: "group_template_member_categories",
  ownerColumn: "member_id",
};

/**
 * A row's tag ids in pick order, read in the same statement as the row (SELECT or RETURNING)
 * as one JSON column, so no second query. The query must name the table `link.table`.
 */
export function tagsColumn(link: TagLink): string {
  return `(SELECT json_group_array(category_id ORDER BY sort_order, category_id)
       FROM ${link.joinTable} WHERE ${link.ownerColumn} = ${link.table}.id) AS category_ids`;
}

/** A row as read with `tagsColumn`: tags still JSON text. */
export type TaggedRow<T extends { category_ids: number[] }> = Omit<T, "category_ids"> & {
  category_ids: string;
};

/** Parses the `tagsColumn` JSON into ids. */
export function withTags<R extends { category_ids: string }>(
  rows: R[],
): (Omit<R, "category_ids"> & { category_ids: number[] })[] {
  return rows.map((r) => ({ ...r, category_ids: JSON.parse(r.category_ids) as number[] }));
}

/** Statements that replace a row's tags (pick order, duplicates dropped) and stamp the live row. */
export function tagStatements(
  link: TagLink,
  owner: RowRef,
  categories: RowRef[],
  stamp: string,
): Statement[] {
  const o = idOf(link.table, owner, "$1");
  const picked = [...new Set(categories)];
  const values = picked.map(
    (category, i) => `(${o}, ${idOf("categories", category, "$" + (i + 2))}, ${i + 1})`,
  );
  return [
    { sql: `DELETE FROM ${link.joinTable} WHERE ${link.ownerColumn} = ${o}`, args: [owner] },
    ...(picked.length === 0
      ? []
      : [
          {
            sql: `INSERT INTO ${link.joinTable} (${link.ownerColumn}, category_id, sort_order)
            VALUES ${values.join(", ")}`,
            args: [owner, ...picked],
          },
        ]),
    {
      sql: `UPDATE ${link.table} SET updated_at = $2 WHERE id = ${o} AND deleted_at IS NULL`,
      args: [owner, stamp],
    },
  ];
}
