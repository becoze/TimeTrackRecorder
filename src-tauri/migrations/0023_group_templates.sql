-- V3.3 T35: group templates (V3 T07), was created only by the old TS runner.
CREATE TABLE IF NOT EXISTS group_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT 'untitled',
  sort_order INTEGER,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS group_template_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  group_id INTEGER NOT NULL,
  topic TEXT NOT NULL DEFAULT 'untitled',
  colour TEXT NOT NULL,
  note TEXT,
  offset_min REAL NOT NULL DEFAULT 0,
  duration_min REAL NOT NULL DEFAULT 0,
  sort_order INTEGER,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (group_id) REFERENCES group_templates(id)
);
CREATE TABLE IF NOT EXISTS group_template_member_categories (
  member_id INTEGER NOT NULL,
  category_id INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY (member_id, category_id),
  FOREIGN KEY (member_id) REFERENCES group_template_members(id),
  FOREIGN KEY (category_id) REFERENCES categories(id)
);
CREATE INDEX IF NOT EXISTS idx_group_templates_uuid ON group_templates(uuid);
CREATE INDEX IF NOT EXISTS idx_group_template_members_group
  ON group_template_members(group_id);
CREATE INDEX IF NOT EXISTS idx_group_template_member_categories_category
  ON group_template_member_categories(category_id);
