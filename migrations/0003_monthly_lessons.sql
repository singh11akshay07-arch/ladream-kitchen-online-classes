-- Existing lessons remain available as legacy lessons (month_key NULL).
ALTER TABLE lessons ADD COLUMN month_key TEXT;
CREATE TABLE IF NOT EXISTS student_month_access (
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month_key TEXT NOT NULL,
  granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (student_id, month_key)
);
CREATE INDEX IF NOT EXISTS idx_student_month_access_month ON student_month_access(month_key);
