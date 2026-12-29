CREATE TABLE refresh_sessions (
  id text PRIMARY KEY,
  started_at integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE retry_attempt_sessions (
  gmail_message_id text NOT NULL,
  session_id text NOT NULL,
  PRIMARY KEY (gmail_message_id, session_id)
);
--> statement-breakpoint
CREATE INDEX retry_attempt_sessions_session_idx ON retry_attempt_sessions (session_id);
