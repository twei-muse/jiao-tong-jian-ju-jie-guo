ALTER TABLE retry_messages ADD COLUMN attempts integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE retry_messages ADD COLUMN last_attempt_at integer;
