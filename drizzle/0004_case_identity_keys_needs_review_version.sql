CREATE TABLE reports_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gmail_message_id TEXT NOT NULL UNIQUE,
  outcome TEXT NOT NULL,
  outcome_manual INTEGER NOT NULL DEFAULT 0,
  case_key TEXT UNIQUE,
  event_key TEXT,
  needs_review INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 0 CHECK (version >= 0),
  case_no TEXT,
  plate TEXT,
  violation TEXT,
  location TEXT,
  violation_time TEXT,
  agency TEXT,
  reason TEXT,
  summary TEXT,
  email_subject TEXT,
  email_from TEXT,
  email_date TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
INSERT INTO reports_new (
  id, gmail_message_id, outcome, outcome_manual, case_key, event_key,
  needs_review, version, case_no, plate, violation, location,
  violation_time, agency, reason, summary, email_subject, email_from,
  email_date, created_at, updated_at
)
SELECT
  id,
  gmail_message_id,
  outcome,
  outcome_manual,
  CASE
    WHEN case_no IS NULL OR trim(case_no) = '' THEN NULL
    WHEN id <> (
      SELECT MIN(r2.id) FROM reports r2
      WHERE r2.case_no IS NOT NULL AND trim(r2.case_no) <> ''
        AND lower(replace(replace(replace(replace(coalesce(r2.agency, ''), ' ', ''), '-', ''), '_', ''), '/', ''))
          = lower(replace(replace(replace(replace(coalesce(reports.agency, ''), ' ', ''), '-', ''), '_', ''), '/', ''))
        AND lower(replace(replace(replace(replace(r2.case_no, ' ', ''), '-', ''), '_', ''), '/', ''))
          = lower(replace(replace(replace(replace(reports.case_no, ' ', ''), '-', ''), '_', ''), '/', ''))
    ) THEN NULL
    ELSE 'case:'
      || lower(replace(replace(replace(replace(coalesce(agency, ''), ' ', ''), '-', ''), '_', ''), '/', ''))
      || ':'
      || lower(replace(replace(replace(replace(case_no, ' ', ''), '-', ''), '_', ''), '/', ''))
  END,
  CASE
    WHEN plate IS NULL OR trim(plate) = ''
      OR violation_time IS NULL OR trim(violation_time) = ''
      OR location IS NULL OR trim(location) = '' THEN NULL
    ELSE 'evt:'
      || lower(replace(replace(replace(replace(plate, ' ', ''), '-', ''), '_', ''), '/', ''))
      || ':'
      || lower(replace(replace(replace(replace(violation_time, ' ', ''), '-', ''), '_', ''), '/', ''))
      || ':'
      || lower(replace(replace(replace(replace(location, ' ', ''), '-', ''), '_', ''), '/', ''))
  END,
  0,
  0,
  case_no, plate, violation, location, violation_time, agency, reason,
  summary, email_subject, email_from, email_date, created_at, updated_at
FROM reports;
--> statement-breakpoint
DROP TABLE reports;
--> statement-breakpoint
ALTER TABLE reports_new RENAME TO reports;
--> statement-breakpoint
CREATE INDEX reports_event_key_idx ON reports (event_key);
--> statement-breakpoint
CREATE INDEX reports_email_date_idx ON reports (email_date);
--> statement-breakpoint
CREATE INDEX reports_outcome_idx ON reports (outcome, needs_review);
--> statement-breakpoint
ALTER TABLE seen_messages ADD COLUMN email_date TEXT;
--> statement-breakpoint
CREATE INDEX seen_case_key_idx ON seen_messages (case_key);
--> statement-breakpoint
CREATE INDEX seen_report_id_idx ON seen_messages (report_id);
--> statement-breakpoint
CREATE TABLE retry_messages (
  gmail_message_id TEXT PRIMARY KEY,
  report_id INTEGER
);
--> statement-breakpoint
CREATE INDEX retry_report_id_idx ON retry_messages (report_id);
