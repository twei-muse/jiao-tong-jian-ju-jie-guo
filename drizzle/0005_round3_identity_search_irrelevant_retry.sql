ALTER TABLE reports ADD COLUMN case_no_norm text;
--> statement-breakpoint
ALTER TABLE reports ADD COLUMN search_key text;
--> statement-breakpoint
ALTER TABLE reports ADD COLUMN email_date_ms integer;
--> statement-breakpoint
ALTER TABLE seen_messages ADD COLUMN kind text NOT NULL DEFAULT 'case';
--> statement-breakpoint
ALTER TABLE seen_messages ADD COLUMN reason text;
--> statement-breakpoint
ALTER TABLE seen_messages ADD COLUMN decided_at integer;
--> statement-breakpoint
ALTER TABLE retry_messages ADD COLUMN case_key text;
--> statement-breakpoint
ALTER TABLE retry_messages ADD COLUMN email_date text;
--> statement-breakpoint
UPDATE reports SET
  case_no_norm = CASE WHEN case_no IS NULL OR length(trim(case_no)) = 0 THEN NULL
    ELSE lower(replace(replace(replace(replace(replace(case_no, ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) END,
  search_key =
    lower(replace(replace(replace(replace(replace(coalesce(plate, ''), ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) ||
    lower(replace(replace(replace(replace(replace(coalesce(violation, ''), ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) ||
    lower(replace(replace(replace(replace(replace(coalesce(location, ''), ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) ||
    lower(replace(replace(replace(replace(replace(coalesce(case_no, ''), ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) ||
    lower(replace(replace(replace(replace(replace(coalesce(agency, ''), ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) ||
    lower(replace(replace(replace(replace(replace(coalesce(summary, ''), ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) ||
    lower(replace(replace(replace(replace(replace(coalesce(reason, ''), ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) ||
    lower(replace(replace(replace(replace(replace(coalesce(email_subject, ''), ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')),
  email_date_ms = CASE WHEN email_date IS NOT NULL AND julianday(email_date) IS NOT NULL
    THEN CAST((julianday(email_date) - 2440587.5) * 86400000 AS INTEGER) ELSE NULL END;
--> statement-breakpoint
UPDATE seen_messages SET kind = 'irrelevant' WHERE case_key IS NULL AND report_id IS NULL;
--> statement-breakpoint
UPDATE reports SET event_key = NULL
WHERE event_key IS NOT NULL
  AND id NOT IN (SELECT MIN(id) FROM reports WHERE event_key IS NOT NULL GROUP BY event_key);
--> statement-breakpoint
UPDATE reports SET event_key =
  'evt:' ||
  lower(replace(replace(replace(replace(replace(plate, ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) || ':' ||
  lower(replace(replace(replace(replace(replace(violation_time, ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) || ':' ||
  lower(replace(replace(replace(replace(replace(location, ' ', ''), '　', ''), '-', ''), '_', ''), '/', ''))
WHERE event_key IS NULL
  AND length(trim(coalesce(plate, ''))) > 0
  AND length(trim(coalesce(violation_time, ''))) > 0
  AND length(trim(coalesce(location, ''))) > 0
  AND id IN (
    SELECT MIN(id) FROM reports
    WHERE event_key IS NULL
      AND length(trim(coalesce(plate, ''))) > 0
      AND length(trim(coalesce(violation_time, ''))) > 0
      AND length(trim(coalesce(location, ''))) > 0
    GROUP BY
      'evt:' ||
      lower(replace(replace(replace(replace(replace(plate, ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) || ':' ||
      lower(replace(replace(replace(replace(replace(violation_time, ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) || ':' ||
      lower(replace(replace(replace(replace(replace(location, ' ', ''), '　', ''), '-', ''), '_', ''), '/', ''))
  )
  AND (
    'evt:' ||
    lower(replace(replace(replace(replace(replace(plate, ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) || ':' ||
    lower(replace(replace(replace(replace(replace(violation_time, ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) || ':' ||
    lower(replace(replace(replace(replace(replace(location, ' ', ''), '　', ''), '-', ''), '_', ''), '/', ''))
  ) NOT IN (SELECT event_key FROM reports WHERE event_key IS NOT NULL);
--> statement-breakpoint
UPDATE reports SET case_key =
  'case:' ||
  lower(replace(replace(replace(replace(replace(coalesce(agency, ''), ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) || ':' ||
  lower(replace(replace(replace(replace(replace(case_no, ' ', ''), '　', ''), '-', ''), '_', ''), '/', ''))
WHERE case_key IS NULL
  AND length(trim(coalesce(case_no, ''))) > 0
  AND id IN (
    SELECT MIN(id) FROM reports
    WHERE case_key IS NULL AND length(trim(coalesce(case_no, ''))) > 0
    GROUP BY
      'case:' ||
      lower(replace(replace(replace(replace(replace(coalesce(agency, ''), ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) || ':' ||
      lower(replace(replace(replace(replace(replace(case_no, ' ', ''), '　', ''), '-', ''), '_', ''), '/', ''))
  )
  AND (
    'case:' ||
    lower(replace(replace(replace(replace(replace(coalesce(agency, ''), ' ', ''), '　', ''), '-', ''), '_', ''), '/', '')) || ':' ||
    lower(replace(replace(replace(replace(replace(case_no, ' ', ''), '　', ''), '-', ''), '_', ''), '/', ''))
  ) NOT IN (SELECT case_key FROM reports WHERE case_key IS NOT NULL);
--> statement-breakpoint
DROP INDEX IF EXISTS reports_event_key_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX reports_event_key_unique ON reports (event_key);
--> statement-breakpoint
CREATE INDEX reports_case_no_norm_idx ON reports (case_no_norm);
--> statement-breakpoint
CREATE INDEX reports_email_date_ms_idx ON reports (email_date_ms);
--> statement-breakpoint
CREATE INDEX seen_kind_decided_idx ON seen_messages (kind, decided_at);
--> statement-breakpoint
CREATE INDEX retry_case_key_idx ON retry_messages (case_key);
