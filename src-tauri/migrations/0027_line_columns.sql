-- V3.4 T62: each station of a Line keeps its own column; the bend's place in minutes from the start.
-- NULL columns = not placed yet (the app places them once, from the old per-device order); NULL turn_min = the middle.
ALTER TABLE activity_objects ADD COLUMN start_col INTEGER;
ALTER TABLE activity_objects ADD COLUMN end_col INTEGER;
ALTER TABLE activity_objects ADD COLUMN turn_min INTEGER;
ALTER TABLE group_template_members ADD COLUMN start_col INTEGER;
ALTER TABLE group_template_members ADD COLUMN end_col INTEGER;
ALTER TABLE group_template_members ADD COLUMN turn_min INTEGER;
