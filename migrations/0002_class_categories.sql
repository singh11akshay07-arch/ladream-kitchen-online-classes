-- La'Dream Kitchen: add the five class categories without deleting existing accounts or lessons.
ALTER TABLE users ADD COLUMN class_category TEXT NOT NULL DEFAULT '';
UPDATE users SET class_category = CASE class_type
  WHEN 'veg' THEN 'vegetarian'
  WHEN 'nonveg' THEN 'nonveg'
  WHEN 'both' THEN 'combined'
  ELSE 'vegetarian'
END WHERE class_category = '';

ALTER TABLE lessons ADD COLUMN class_category TEXT NOT NULL DEFAULT '';
UPDATE lessons SET class_category = CASE category
  WHEN 'veg' THEN 'vegetarian'
  WHEN 'nonveg' THEN 'nonveg'
  ELSE 'vegetarian'
END WHERE class_category = '';

CREATE INDEX IF NOT EXISTS idx_users_class_category ON users(class_category);
CREATE INDEX IF NOT EXISTS idx_lessons_class_category ON lessons(class_category, published);
