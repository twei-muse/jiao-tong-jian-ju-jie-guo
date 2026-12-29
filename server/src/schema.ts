import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const reports = sqliteTable(
  "reports",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    gmailMessageId: text("gmail_message_id").notNull().unique(),
    outcome: text("outcome", { enum: ["success", "failure", "pending"] }).notNull(),
    outcomeManual: integer("outcome_manual", { mode: "boolean" })
      .notNull()
      .default(false),
    // Case identity, namespaced by agency: case:<agency>:<caseNo>.
    // Unique so two concurrent saves cannot create the same case twice;
    // NULL (no case number) rows are exempt, as SQLite allows many NULLs.
    caseKey: text("case_key").unique(),
    // Second identity key: plate + violation time + location. Stored
    // alongside caseKey so an email carrying only one of the two keys
    // still matches a case recorded with both. Unique (like caseKey) so
    // two concurrent event-only saves cannot both insert: one conflicts,
    // rolls back, and its retry merges into the winner's row.
    eventKey: text("event_key"),
    // Derived lookup columns, recomputed on every write from the fields
    // above: normalized case number (targeted candidate loading),
    // normalized search text (SQL LIKE search), and the email instant in
    // epoch ms (SQL ordering independent of ISO offset format).
    caseNoNorm: text("case_no_norm"),
    searchKey: text("search_key"),
    emailDateMs: integer("email_date_ms"),
    // Pending because the result could not be determined yet (attachment
    // unreadable / insufficient evidence), as opposed to a genuine
    // 受理/處理中 notice. Shown as 待確認 and retried on the next scan.
    needsReview: integer("needs_review", { mode: "boolean" })
      .notNull()
      .default(false),
    // Optimistic-concurrency version. saveReports updates a row only
    // when the version still matches its snapshot (a mismatch writes -1
    // and trips the CHECK below, rolling back the whole batch for a
    // retry), so a manual correction or delete landing mid-save is
    // never overwritten by the stale snapshot.
    version: integer("version").notNull().default(0),
    caseNo: text("case_no"),
    plate: text("plate"),
    violation: text("violation"),
    location: text("location"),
    violationTime: text("violation_time"),
    agency: text("agency"),
    reason: text("reason"),
    summary: text("summary"),
    emailSubject: text("email_subject"),
    emailFrom: text("email_from"),
    emailDate: text("email_date"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    check("reports_version_nonneg", sql`${table.version} >= 0`),
    uniqueIndex("reports_event_key_unique").on(table.eventKey),
    index("reports_email_date_idx").on(table.emailDate),
    index("reports_case_no_norm_idx").on(table.caseNoNorm),
    index("reports_email_date_ms_idx").on(table.emailDateMs),
    index("reports_outcome_idx").on(table.outcome, table.needsReview),
  ],
);

// Tombstones: message ids the user deleted. saveReports always skips these,
// so a deleted case never reappears on the next Gmail scan.
export const ignoredMessages = sqliteTable("ignored_messages", {
  gmailMessageId: text("gmail_message_id").primaryKey(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Every Gmail message already folded into a case (including forwarded copies
// merged into an existing case) or examined and found clearly irrelevant,
// so re-scans skip them server-side. emailDate lets the refresh prompt list
// only the known ids inside the current scan window.
export const seenMessages = sqliteTable(
  "seen_messages",
  {
    gmailMessageId: text("gmail_message_id").primaryKey(),
    caseKey: text("case_key"),
    reportId: integer("report_id"),
    emailDate: text("email_date"),
    // "case" = folded into a report case; "irrelevant" = examined and
    // judged unrelated. Irrelevant judgments keep their reason and
    // decision time so a misjudgment is visible in the UI, can be
    // cancelled there, and expires back into the unknown pool.
    kind: text("kind", { enum: ["case", "irrelevant"] })
      .notNull()
      .default("case"),
    reason: text("reason"),
    decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("seen_case_key_idx").on(table.caseKey),
    index("seen_report_id_idx").on(table.reportId),
    index("seen_kind_decided_idx").on(table.kind, table.decidedAt),
  ],
);

// Messages whose result could not be determined (attachment unreadable /
// insufficient evidence). They are deliberately NOT in seen_messages: the
// next refresh re-reads them by id until they resolve.
export const retryMessages = sqliteTable(
  "retry_messages",
  {
    gmailMessageId: text("gmail_message_id").primaryKey(),
    reportId: integer("report_id"),
    // Case identity + email date of the undetermined message, so a manual
    // outcome correction can clear every retry entry for the case (even
    // ones recorded before the report row had an id) and the refresh
    // prompt can list retries oldest-first without loading them all.
    caseKey: text("case_key"),
    emailDate: text("email_date"),
    // How many scans have re-read this message without resolving it.
    // The refresh prompt lists retries fewest-attempts first (and caps
    // their share of the unknown quota), so a pile of permanently
    // unreadable mail rotates instead of starving new unknown mail.
    attempts: integer("attempts").notNull().default(0),
    lastAttemptAt: integer("last_attempt_at", { mode: "timestamp_ms" }),
    // Refresh session that last counted an attempt for this message.
    // recordRetryAttempts is idempotent per (message, session): a
    // repeated call within the same refresh never double-counts.
    lastRecordSession: text("last_record_session"),
  },
  (table) => [
    index("retry_report_id_idx").on(table.reportId),
    index("retry_case_key_idx").on(table.caseKey),
  ],
);

// Refresh sessions issued by refreshReports, one row per session so
// concurrent refreshes register atomically without overwriting each
// other (the previous meta JSON array was read-modify-write).
export const refreshSessions = sqliteTable("refresh_sessions", {
  id: text("id").primaryKey(),
  startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
  // Who triggered this refresh (W-15): manual = person on the page,
  // agent = owner's Muse, schedule = cron. Only schedule sessions record slot
  // evidence, judged by startedAt when saveReports reports back with
  // this session id.
  trigger: text("trigger", { enum: ["manual", "agent", "schedule"] })
    .notNull()
    .default("manual"),
});

// (message, session) pairs that have already counted a retry attempt.
// The primary key makes claiming an attempt atomic: alternating between
// several valid sessions can never recount a session for a message.
export const retryAttemptSessions = sqliteTable(
  "retry_attempt_sessions",
  {
    gmailMessageId: text("gmail_message_id").notNull(),
    sessionId: text("session_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.gmailMessageId, table.sessionId] }),
    index("retry_attempt_sessions_session_idx").on(table.sessionId),
  ],
);

export const meta = sqliteTable("meta", {
  key: text("key").primaryKey(),
  value: text("value"),
});
