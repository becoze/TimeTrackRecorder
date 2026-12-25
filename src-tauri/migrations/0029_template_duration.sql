ALTER TABLE templates ADD COLUMN duration_min INTEGER
  CHECK (duration_min IS NULL OR (typeof(duration_min) = 'integer' AND duration_min BETWEEN 1 AND 10080));
