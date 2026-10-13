-- V3.3 T35: plan instances on Home (V3 T08), was created only by the old TS runner.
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
