-- V3.3 T35: was created only by the old TS runner. IF NOT EXISTS keeps databases it already patched.
CREATE TABLE IF NOT EXISTS activity_object_categories (
  activity_id INTEGER NOT NULL,
  category_id INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY (activity_id, category_id),
  FOREIGN KEY (activity_id) REFERENCES activity_objects(id),
  FOREIGN KEY (category_id) REFERENCES categories(id)
);
CREATE INDEX IF NOT EXISTS idx_activity_object_categories_category
  ON activity_object_categories(category_id);
