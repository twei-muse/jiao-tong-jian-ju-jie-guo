ALTER TABLE reports ADD COLUMN outcome_manual INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE reports ADD COLUMN case_key TEXT;
--> statement-breakpoint
CREATE TABLE ignored_messages (
  gmail_message_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE seen_messages (
  gmail_message_id TEXT PRIMARY KEY,
  case_key TEXT,
  report_id INTEGER
);
--> statement-breakpoint
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
--> statement-breakpoint
INSERT OR IGNORE INTO seen_messages (gmail_message_id, case_key, report_id)
SELECT gmail_message_id, case_key, id FROM reports;
