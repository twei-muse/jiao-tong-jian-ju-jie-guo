import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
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
    // still matches a case recorded with both.
    eventKey: text("event_key"),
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
    index("reports_event_key_idx").on(table.eventKey),
    index("reports_email_date_idx").on(table.emailDate),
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
  },
  (table) => [
    index("seen_case_key_idx").on(table.caseKey),
    index("seen_report_id_idx").on(table.reportId),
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
  },
  (table) => [index("retry_report_id_idx").on(table.reportId)],
);

export const meta = sqliteTable("meta", {
  key: text("key").primaryKey(),
  value: text("value"),
});
