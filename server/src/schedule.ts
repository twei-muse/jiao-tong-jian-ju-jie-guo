// Single source of truth for the scheduled Gmail refresh (W-10/W-11).
//
// The actual timer is the cron job named by `cronJobId`. This config is
// bound to it programmatically, not just by comment:
//   - REFRESH_CRON_SPEC below is the machine-readable spec the cron job
//     is created/synced from (artifact refresh trigger), and
//     schedule.test.ts pins the spec to this config.
//   - refreshReports records every schedule-delegated run, and
//     listReports compares those runs against this config
//     (isOnSchedule / overdue), so a cron job that drifted, was
//     retimed, or stopped surfaces as a warning in the UI instead of
//     silently disagreeing with the copy.
// Every UI string about the schedule is generated from this config —
// no other file restates the interval or the times. Changing the
// schedule means changing this file and re-syncing the cron job from
// REFRESH_CRON_SPEC in the same edit.
export const REFRESH_SCHEDULE = {
  cronJobId: "jiao-tong-jian-ju-jie-guo-refresh",
  intervalHours: 6,
  // First run of the day, wall-clock in `timezone`; the remaining runs
  // follow every `intervalHours`.
  anchorTime: "08:00",
  timezone: "Asia/Taipei",
} as const;

/** Run times within a day, derived from the anchor time and interval. */
export function refreshTimes(): string[] {
  const [anchorHour = 0, anchorMinute = 0] = REFRESH_SCHEDULE.anchorTime
    .split(":")
    .map(Number);
  const times: string[] = [];
  for (let offset = 0; offset < 24; offset += REFRESH_SCHEDULE.intervalHours) {
    const hour = (anchorHour + offset) % 24;
    times.push(
      `${String(hour).padStart(2, "0")}:${String(anchorMinute).padStart(2, "0")}`,
    );
  }
  return times;
}

/** Interval label for UI copy. */
export const REFRESH_INTERVAL_LABEL = `每 ${REFRESH_SCHEDULE.intervalHours} 小時`;

/** Full schedule label for UI copy. */
export const REFRESH_SCHEDULE_LABEL = `${REFRESH_INTERVAL_LABEL}自動檢查一次（${refreshTimes().join("、")}）`;

/**
 * Machine-readable cron spec derived from REFRESH_SCHEDULE: the artifact
 * refresh trigger (cron job `id`, owner `space:<slug>`) is created and
 * synced from exactly this, calling `action` on an interval schedule
 * anchored at `anchorTime` in `timezone`.
 */
export const REFRESH_CRON_SPEC = {
  id: REFRESH_SCHEDULE.cronJobId,
  action: "refreshReports",
  schedule: {
    kind: "interval",
    every: `${REFRESH_SCHEDULE.intervalHours}h`,
    anchorTime: REFRESH_SCHEDULE.anchorTime,
    timezone: REFRESH_SCHEDULE.timezone,
  },
} as const;

/** How far a scheduled run may land from its slot and still count as
 * on-schedule (early dispatch and catch-up runs included). */
export const SCHEDULE_TOLERANCE_MINUTES = 30;

/** Grace beyond one interval before a missing scheduled run is overdue. */
export const SCHEDULE_OVERDUE_GRACE_MINUTES = 30;

/**
 * Hard deadline, in intervals since tracking started, for the first
 * recorded scheduled run (W-13). The delegate-marker fallback (fresh
 * manual checks judging "ok") only holds until this deadline: beyond
 * it, still having no schedule record is "overdue" no matter how
 * often manual checks succeed, so frequent manual refreshes cannot
 * mask a dead cron forever.
 */
export const SCHEDULE_FIRST_RECORD_DEADLINE_INTERVALS = 2;

function zonedParts(date: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: REFRESH_SCHEDULE.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  };
}

/** Offset of the schedule timezone from UTC at `date`, in ms. */
function timezoneOffsetMs(date: Date): number {
  const p = zonedParts(date);
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wallAsUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Instant of a wall-clock time in the schedule timezone. */
function zonedTimeToInstant(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date {
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  // Two passes so the offset is read at (near) the target instant.
  let instant = wallAsUtc - timezoneOffsetMs(new Date(wallAsUtc));
  instant = wallAsUtc - timezoneOffsetMs(new Date(instant));
  return new Date(instant);
}

/** Next scheduled run strictly after `from`. */
export function nextRefreshRun(from: Date): Date {
  const p = zonedParts(from);
  const slots = refreshTimes()
    .map((t) => {
      const [hour = 0, minute = 0] = t.split(":").map(Number);
      return { hour, minute };
    })
    .sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));
  for (const slot of slots) {
    const candidate = zonedTimeToInstant(p.year, p.month, p.day, slot.hour, slot.minute);
    if (candidate.getTime() > from.getTime()) return candidate;
  }
  const first = slots[0] ?? { hour: 0, minute: 0 };
  const tomorrow = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
  return zonedTimeToInstant(
    tomorrow.getUTCFullYear(),
    tomorrow.getUTCMonth() + 1,
    tomorrow.getUTCDate(),
    first.hour,
    first.minute,
  );
}

/** True when `instant` lands within tolerance of a scheduled slot. */
export function isOnSchedule(
  instant: Date,
  toleranceMinutes: number = SCHEDULE_TOLERANCE_MINUTES,
): boolean {
  const p = zonedParts(instant);
  const minuteOfDay = p.hour * 60 + p.minute + p.second / 60;
  return refreshTimes().some((t) => {
    const [hour = 0, minute = 0] = t.split(":").map(Number);
    const slot = hour * 60 + minute;
    const distance = Math.min(
      Math.abs(minuteOfDay - slot),
      24 * 60 - Math.abs(minuteOfDay - slot),
    );
    return distance <= toleranceMinutes;
  });
}

export type ScheduleHealthState =
  | "ok"
  | "unknown"
  | "suspected"
  | "offSchedule"
  | "overdue";

/**
 * Judge the recorded schedule-delegated runs against this config.
 * `lastScheduledAt` is when the cron last invoked refreshReports (null
 * if never recorded); `lastSuccessAt` is the last completed check from
 * any trigger; `trackingSince` is when schedule tracking started
 * (first evaluation after deploy).
 *
 * Before the first recorded run this never reports "overdue" while the
 * next slot is still ahead (W-12): a fresh deploy, or a platform that
 * stopped marking schedule-delegated calls, must not look like a dead
 * cron. Only once a full interval + grace has passed since tracking
 * started with still no record does it judge by fallback evidence —
 * checks completing on cadence mean the cron is running even if the
 * delegate marker is missing ("ok"); stale checks on top of the
 * missing record mean the cron really stopped ("overdue"). That
 * fallback is capped (W-13): past
 * SCHEDULE_FIRST_RECORD_DEADLINE_INTERVALS intervals since tracking
 * started, no record is "overdue" even if manual checks keep
 * succeeding, so manual refreshes cannot mask a dead cron.
 */
export function scheduleHealth(input: {
  now: Date;
  lastScheduledAt: Date | null;
  lastScheduledOnSchedule: boolean | null;
  lastSuccessAt: Date | null;
  trackingSince: Date | null;
  /** Slot instants evidenced by schedule-triggered checks. */
  slotEvidenceAt?: Date[];
  /** Slot instants evidenced by precisely slot-aligned agent checks. */
  agentSlotEvidenceAt?: Date[];
}): ScheduleHealthState {
  const {
    now,
    lastScheduledAt,
    lastScheduledOnSchedule,
    lastSuccessAt,
    trackingSince,
    slotEvidenceAt = [],
    agentSlotEvidenceAt = [],
  } = input;
  // W-14: slot-aligned completions are schedule evidence independent
  // of the delegate marker. Two distinct recent slots judge "ok" even
  // with no (or a stale) delegate record, so a permanently broken
  // marker does not warn forever while the cron demonstrably runs.
  if (hasSlotEvidence(now, slotEvidenceAt)) return "ok";
  // W-17..19: delegate degraded to "agent" — precisely slot-aligned
  // agent starts are fallback evidence, but time alignment alone is
  // inference, not identity, however many slots it spans: agent
  // fallback only ever downgrades to "suspected" （疑似排程）, never
  // "ok". Only formal schedule-trigger evidence judges "ok".
  if (hasConsecutiveSlotEvidence(now, agentSlotEvidenceAt, 2)) {
    return "suspected";
  }
  const overdueAfterMs =
    (REFRESH_SCHEDULE.intervalHours * 60 + SCHEDULE_OVERDUE_GRACE_MINUTES) *
    60 *
    1000;
  if (lastScheduledAt !== null) {
    // Once a scheduled run has been recorded, only scheduled runs
    // count as evidence: manual refreshes must not mask a dead cron.
    if (now.getTime() - lastScheduledAt.getTime() > overdueAfterMs) {
      return "overdue";
    }
    if (lastScheduledOnSchedule === false) return "offSchedule";
    return "ok";
  }
  // No recorded run yet: wait for the first slot after tracking began.
  if (
    trackingSince === null ||
    now.getTime() - trackingSince.getTime() <= overdueAfterMs
  ) {
    return "unknown";
  }
  // A full interval passed with no record. Fall back to check cadence:
  // fresh completions mean the cron runs but its delegate marker is
  // missing; stale completions mean nothing is running. The fallback
  // expires at the first-record deadline (W-13): beyond it, frequent
  // manual checks no longer keep this "ok".
  const firstRecordDeadlineMs =
    (REFRESH_SCHEDULE.intervalHours *
      SCHEDULE_FIRST_RECORD_DEADLINE_INTERVALS *
      60 +
      SCHEDULE_OVERDUE_GRACE_MINUTES) *
    60 *
    1000;
  if (
    trackingSince !== null &&
    now.getTime() - trackingSince.getTime() > firstRecordDeadlineMs
  ) {
    return "overdue";
  }
  if (
    lastSuccessAt !== null &&
    now.getTime() - lastSuccessAt.getTime() <= overdueAfterMs
  ) {
    return "ok";
  }
  return "overdue";
}

/**
 * Slot-aligned completion evidence (W-14): a check that completes
 * shortly after a configured slot is verifiable evidence the cron ran
 * that slot, independent of the platform's delegate marker. A manual
 * check can land in one slot window by chance, so health requires
 * evidence at two distinct recent slots (see hasSlotEvidence).
 */
export const SCHEDULE_SLOT_EVIDENCE_EARLY_MINUTES = 10;
export const SCHEDULE_SLOT_EVIDENCE_WINDOW_MINUTES = 60;

/** The slot instant `instant` is completion evidence for, or null. */
export function slotEvidenceFor(instant: Date): Date | null {
  const p = zonedParts(instant);
  for (const dayOffset of [-1, 0]) {
    const day = new Date(Date.UTC(p.year, p.month - 1, p.day + dayOffset));
    for (const t of refreshTimes()) {
      const [hour = 0, minute = 0] = t.split(":").map(Number);
      const slot = zonedTimeToInstant(
        day.getUTCFullYear(),
        day.getUTCMonth() + 1,
        day.getUTCDate(),
        hour,
        minute,
      );
      const deltaMs = instant.getTime() - slot.getTime();
      if (
        deltaMs >= -SCHEDULE_SLOT_EVIDENCE_EARLY_MINUTES * 60 * 1000 &&
        deltaMs <= SCHEDULE_SLOT_EVIDENCE_WINDOW_MINUTES * 60 * 1000
      ) {
        return slot;
      }
    }
  }
  return null;
}

/**
 * True when recorded slot evidence shows the cron running on cadence:
 * at least two distinct evidence slots within the last two intervals
 * + grace, the latest within one interval + grace. This keeps health
 * "ok" when the delegate marker is permanently broken but checks keep
 * completing at the configured slots, and returns to "overdue" once
 * the evidence itself goes stale.
 */
export function hasSlotEvidence(now: Date, evidenceSlots: Date[]): boolean {
  const graceMs = SCHEDULE_OVERDUE_GRACE_MINUTES * 60 * 1000;
  const intervalMs = REFRESH_SCHEDULE.intervalHours * 60 * 60 * 1000;
  const distinct = [
    ...new Set(evidenceSlots.map((d) => d.getTime())),
  ].sort((a, b) => b - a);
  const latest = distinct[0];
  if (latest === undefined) return false;
  if (now.getTime() - latest > intervalMs + graceMs) return false;
  const recent = distinct.filter(
    (t) => now.getTime() - t <= 2 * intervalMs + graceMs,
  );
  return recent.length >= 2;
}

/**
 * Who triggered a refresh (W-15/W-16): "manual" is a person tapping
 * 立即檢查新信 on the page; "agent" is the owner's Muse acting from
 * chat; "schedule" is the cron. Only the schedule trigger records
 * slot evidence — manual and agent-triggered checks at slot times
 * cannot fake schedule evidence.
 */
export type RefreshTrigger = "manual" | "agent" | "schedule";

export function shouldRecordSlotEvidence(trigger: RefreshTrigger): boolean {
  return trigger === "schedule";
}

/**
 * Slot evidence judged by when a schedule-triggered refresh STARTED, not when
 * it completed (W-15): a scheduled check that takes over an hour to
 * finish still evidences its slot. Returns the slot instant when the
 * start lands within schedule tolerance of it, else null.
 */
export function slotEvidenceForStart(
  startedAt: Date,
  toleranceMinutes: number = SCHEDULE_TOLERANCE_MINUTES,
): Date | null {
  const p = zonedParts(startedAt);
  let best: { slot: Date; distanceMs: number } | null = null;
  for (const dayOffset of [-1, 0, 1]) {
    const day = new Date(Date.UTC(p.year, p.month - 1, p.day + dayOffset));
    for (const t of refreshTimes()) {
      const [hour = 0, minute = 0] = t.split(":").map(Number);
      const slot = zonedTimeToInstant(
        day.getUTCFullYear(),
        day.getUTCMonth() + 1,
        day.getUTCDate(),
        hour,
        minute,
      );
      const distanceMs = Math.abs(startedAt.getTime() - slot.getTime());
      if (best === null || distanceMs < best.distanceMs) {
        best = { slot, distanceMs };
      }
    }
  }
  if (best !== null && best.distanceMs <= toleranceMinutes * 60 * 1000) {
    return best.slot;
  }
  return null;
}

/**
 * Delegate-degradation fallback (W-17/W-18): if the cron's delegate
 * marker degrades from "schedule" to "agent", its runs still start
 * at the configured slots (within this window, allowing cron delay).
 * Agent-triggered starts inside it are recorded as fallback
 * evidence. Time alignment is inference, not identity, so agent
 * fallback only ever downgrades health to "suspected" （疑似排程）,
 * never "ok" — only formal schedule-trigger evidence judges "ok".
 * A single aligned agent check proves nothing.
 */
export const SCHEDULE_AGENT_EVIDENCE_TOLERANCE_MINUTES = 15;

export function hasConsecutiveSlotEvidence(
  now: Date,
  evidenceSlots: Date[],
  requiredSlots = 2,
): boolean {
  if (!hasSlotEvidence(now, evidenceSlots)) return false;
  const intervalMs = REFRESH_SCHEDULE.intervalHours * 60 * 60 * 1000;
  const distinct = [...new Set(evidenceSlots.map((d) => d.getTime()))].sort(
    (a, b) => b - a,
  );
  if (distinct.length < requiredSlots) return false;
  for (let i = 0; i + 1 < requiredSlots; i++) {
    const newer = distinct[i];
    const older = distinct[i + 1];
    if (newer === undefined || older === undefined) return false;
    if (newer - older !== intervalMs) return false;
  }
  return true;
}
