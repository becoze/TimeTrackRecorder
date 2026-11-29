-- V3.4 T69: each station keeps its slot in its column: -1 left, 0 the centre, 1 right of the column's centre line.
-- Every row so far sits in the centre.
ALTER TABLE activity_objects ADD COLUMN start_slot INTEGER NOT NULL DEFAULT 0;
ALTER TABLE activity_objects ADD COLUMN end_slot INTEGER NOT NULL DEFAULT 0;
ALTER TABLE group_template_members ADD COLUMN start_slot INTEGER NOT NULL DEFAULT 0;
ALTER TABLE group_template_members ADD COLUMN end_slot INTEGER NOT NULL DEFAULT 0;
