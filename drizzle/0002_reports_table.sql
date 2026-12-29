DROP TABLE IF EXISTS entry_details;
--> statement-breakpoint
DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gmail_message_id TEXT NOT NULL UNIQUE,
  outcome TEXT NOT NULL,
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
