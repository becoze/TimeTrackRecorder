-- TTR V3 schema (activity_objects: start_at/end_at UTC — V2.2 T03;
-- templates: T05 drop name, required topic/colour, sort_order)
-- Applied via lib/db/migrations.ts + Tauri SQL migrations

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  colour TEXT,
  parent_id INTEGER,
  sort_order INTEGER,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (parent_id) REFERENCES categories(id)
);

CREATE TABLE IF NOT EXISTS activity_objects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  topic TEXT NOT NULL DEFAULT 'untitled',
  category_id INTEGER,
  colour TEXT,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  note TEXT,
  parent_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (category_id) REFERENCES categories(id),
  FOREIGN KEY (parent_id) REFERENCES activity_objects(id)
);

CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  category_id INTEGER,
  colour TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT 'untitled',
  note TEXT,
  sort_order INTEGER,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (category_id) REFERENCES categories(id)
);

CREATE TABLE IF NOT EXISTS template_categories (
  template_id INTEGER NOT NULL,
  category_id INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY (template_id, category_id),
  FOREIGN KEY (template_id) REFERENCES templates(id),
  FOREIGN KEY (category_id) REFERENCES categories(id)
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_object_categories (
  activity_id INTEGER NOT NULL,
  category_id INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY (activity_id, category_id),
  FOREIGN KEY (activity_id) REFERENCES activity_objects(id),
  FOREIGN KEY (category_id) REFERENCES categories(id)
);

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

CREATE INDEX IF NOT EXISTS idx_activity_objects_uuid ON activity_objects(uuid);
CREATE INDEX IF NOT EXISTS idx_activity_objects_start_at ON activity_objects(start_at);
CREATE INDEX IF NOT EXISTS idx_activity_object_categories_category
  ON activity_object_categories(category_id);
CREATE INDEX IF NOT EXISTS idx_categories_uuid ON categories(uuid);
CREATE INDEX IF NOT EXISTS idx_templates_uuid ON templates(uuid);
CREATE INDEX IF NOT EXISTS idx_template_categories_category
  ON template_categories(category_id);
CREATE INDEX IF NOT EXISTS idx_group_templates_uuid ON group_templates(uuid);
CREATE INDEX IF NOT EXISTS idx_group_template_members_group
  ON group_template_members(group_id);
CREATE INDEX IF NOT EXISTS idx_group_template_member_categories_category
  ON group_template_member_categories(category_id);

-- T08 plan instance (Home copy of a group). origin_at is group t=0.
CREATE TABLE IF NOT EXISTS plan_instances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  origin_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS plan_instance_members (
  instance_id INTEGER NOT NULL,
  activity_id INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY (instance_id, activity_id),
  FOREIGN KEY (instance_id) REFERENCES plan_instances(id),
  FOREIGN KEY (activity_id) REFERENCES activity_objects(id)
);

CREATE INDEX IF NOT EXISTS idx_plan_instances_uuid ON plan_instances(uuid);
CREATE INDEX IF NOT EXISTS idx_plan_instance_members_activity
  ON plan_instance_members(activity_id);
