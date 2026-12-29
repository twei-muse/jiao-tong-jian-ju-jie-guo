import { describe, expect, test } from "bun:test";
import {
  REFRESH_CRON_SPEC,
  REFRESH_SCHEDULE,
  REFRESH_SCHEDULE_LABEL,
  hasConsecutiveSlotEvidence,
  hasSlotEvidence,
  isOnSchedule,
  nextRefreshRun,
  refreshTimes,
  scheduleHealth,
  shouldRecordSlotEvidence,
  slotEvidenceFor,
  slotEvidenceForStart,
} from "./schedule";

// W-11: the cron spec, the UI copy, and the drift checks must all stay
// derived from REFRESH_SCHEDULE. If the schedule changes, these tests
// pin every consumer to the same config.
describe("refresh schedule binding", () => {
  test("run times derive from anchor + interval", () => {
    expect(refreshTimes()).toEqual(["08:00", "14:00", "20:00", "02:00"]);
    expect(REFRESH_SCHEDULE_LABEL).toBe(
      `每 ${REFRESH_SCHEDULE.intervalHours} 小時自動檢查一次（${refreshTimes().join("、")}）`,
    );
  });

  test("cron spec is derived from the same config", () => {
    expect(REFRESH_CRON_SPEC.id).toBe(REFRESH_SCHEDULE.cronJobId);
    expect(REFRESH_CRON_SPEC.action).toBe("refreshReports");
    expect(REFRESH_CRON_SPEC.schedule).toEqual({
      kind: "interval",
      every: `${REFRESH_SCHEDULE.intervalHours}h`,
      anchorTime: REFRESH_SCHEDULE.anchorTime,
      timezone: REFRESH_SCHEDULE.timezone,
    });
    expect(refreshTimes()).toContain(REFRESH_CRON_SPEC.schedule.anchorTime);
  });

  test("next run lands on the next slot in Asia/Taipei", () => {
    // 2026-12-29 14:32 Taipei = 06:32 UTC; next slot is 20:00 Taipei.
    expect(nextRefreshRun(new Date("2026-12-29T06:32:00Z")).toISOString()).toBe(
      "2026-12-29T12:00:00.000Z",
    );
    // Exactly on a slot, the next run is the following slot.
    expect(nextRefreshRun(new Date("2026-12-29T12:00:00Z")).toISOString()).toBe(
      "2026-12-29T18:00:00.000Z",
    );
    // 23:00 Taipei rolls to the 02:00 slot next day.
    expect(nextRefreshRun(new Date("2026-12-29T15:00:00Z")).toISOString()).toBe(
      "2026-12-29T18:00:00.000Z",
    );
  });

  test("on-schedule check tolerates early/late dispatch only", () => {
    expect(isOnSchedule(new Date("2026-12-29T12:00:00Z"))).toBe(true); // 20:00 Taipei
    expect(isOnSchedule(new Date("2026-12-29T11:55:00Z"))).toBe(true); // 5 min early
    expect(isOnSchedule(new Date("2026-12-29T12:29:00Z"))).toBe(true); // 29 min late
    expect(isOnSchedule(new Date("2026-12-29T13:00:00Z"))).toBe(false); // 21:00 Taipei
    expect(isOnSchedule(new Date("2026-12-29T09:00:00Z"))).toBe(false); // 17:00 Taipei
  });

  test("health: unknown before any evidence, ok after an on-time run", () => {
    const now = new Date("2026-12-29T06:32:00Z");
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: null,
        trackingSince: null,
      }),
    ).toBe("unknown");
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: new Date("2026-12-29T06:00:00Z"), // 14:00 Taipei
        lastScheduledOnSchedule: true,
        lastSuccessAt: new Date("2026-12-29T06:01:00Z"),
        trackingSince: new Date("2026-12-29T00:00:00Z"),
      }),
    ).toBe("ok");
  });

  test("health: off-schedule run is flagged, dead cron is overdue", () => {
    const now = new Date("2026-12-29T06:32:00Z");
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: new Date("2026-12-29T05:00:00Z"), // 13:00 Taipei
        lastScheduledOnSchedule: false,
        lastSuccessAt: new Date("2026-12-29T05:01:00Z"),
        trackingSince: new Date("2026-12-29T00:00:00Z"),
      }),
    ).toBe("offSchedule");
    // Last scheduled run 7h ago: overdue even if a manual refresh just
    // succeeded — manual runs must not mask a dead cron.
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: new Date("2026-12-28T23:32:00Z"),
        lastScheduledOnSchedule: true,
        lastSuccessAt: now,
        trackingSince: new Date("2026-12-29T00:00:00Z"),
      }),
    ).toBe("overdue");
  });

  test("health W-12: no false overdue before the first recorded run", () => {
    const now = new Date("2026-12-29T06:32:00Z"); // 14:32 Taipei
    // Tracking just started and the last success is stale (e.g. checks
    // failing, or deploy before the next slot): unknown, not overdue.
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: new Date("2026-12-28T23:00:00Z"),
        trackingSince: new Date("2026-12-29T06:30:00Z"),
      }),
    ).toBe("unknown");
    // Tracking marker not written yet at all: unknown.
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: new Date("2026-12-28T23:00:00Z"),
        trackingSince: null,
      }),
    ).toBe("unknown");
    // A full interval + grace since tracking started, still no record,
    // but checks keep completing on cadence: the cron runs and only
    // the delegate marker is missing — fallback judges ok.
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: new Date("2026-12-29T06:01:00Z"),
        trackingSince: new Date("2026-12-28T20:00:00Z"),
      }),
    ).toBe("ok");
    // Same window with stale checks too: nothing is running, overdue.
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: new Date("2026-12-28T23:00:00Z"),
        trackingSince: new Date("2026-12-28T20:00:00Z"),
      }),
    ).toBe("overdue");
  });

  test("health W-13: manual checks cannot mask a dead cron forever", () => {
    const now = new Date("2026-12-29T06:32:00Z"); // 14:32 Taipei
    // Tracking started 13h ago (> 2 intervals + grace), still no
    // schedule record, but a manual check just succeeded: overdue,
    // not an indefinite fallback "ok".
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: now,
        trackingSince: new Date("2026-12-28T17:32:00Z"),
      }),
    ).toBe("overdue");
    // Just inside the deadline (12h since tracking) with a fresh
    // manual check: fallback still judges ok.
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: now,
        trackingSince: new Date("2026-12-28T18:32:00Z"),
      }),
    ).toBe("ok");
  });

  test("slot evidence window around configured slots", () => {
    // 14:20 Taipei completes the 14:00 slot; 13:55 is early dispatch.
    expect(slotEvidenceFor(new Date("2026-12-29T06:20:00Z"))?.toISOString()).toBe(
      "2026-12-29T06:00:00.000Z",
    );
    expect(slotEvidenceFor(new Date("2026-12-29T05:55:00Z"))?.toISOString()).toBe(
      "2026-12-29T06:00:00.000Z",
    );
    // 15:30 Taipei is outside every slot window.
    expect(slotEvidenceFor(new Date("2026-12-29T07:30:00Z"))).toBeNull();
  });

  test("health W-14: slot evidence outlives a dead delegate marker", () => {
    const now = new Date("2026-12-29T06:32:00Z"); // 14:32 Taipei
    const evidence = [
      new Date("2026-12-29T00:00:00Z"), // 08:00 Taipei slot
      new Date("2026-12-29T06:00:00Z"), // 14:00 Taipei slot
    ];
    expect(hasSlotEvidence(now, evidence)).toBe(true);
    // No delegate record ever, tracking long past the W-13 deadline,
    // but checks keep completing at the slots: ok, not a permanent
    // overdue warning.
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: new Date("2026-12-29T06:20:00Z"),
        trackingSince: new Date("2026-12-26T00:00:00Z"),
        slotEvidenceAt: evidence,
      }),
    ).toBe("ok");
    // Delegate record went stale (marker broke after working) but
    // slot evidence is current: still ok.
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: new Date("2026-12-27T06:00:00Z"),
        lastScheduledOnSchedule: true,
        lastSuccessAt: new Date("2026-12-29T06:20:00Z"),
        trackingSince: new Date("2026-12-26T00:00:00Z"),
        slotEvidenceAt: evidence,
      }),
    ).toBe("ok");
    // One aligned completion only (a manual check at a slot) past the
    // deadline is not enough evidence: overdue stands.
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: now,
        trackingSince: new Date("2026-12-26T00:00:00Z"),
        slotEvidenceAt: [new Date("2026-12-29T06:00:00Z")],
      }),
    ).toBe("overdue");
    // Evidence itself goes stale (cron really stopped): overdue.
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: now,
        trackingSince: new Date("2026-12-26T00:00:00Z"),
        slotEvidenceAt: [
          new Date("2026-12-28T12:00:00Z"),
          new Date("2026-12-28T18:00:00Z"),
        ],
      }),
    ).toBe("overdue");
  });
});

describe("slot evidence trigger separation (W-15)", () => {
  test("only schedule checks record evidence (W-16)", () => {
    expect(shouldRecordSlotEvidence("manual")).toBe(false);
    // Agent-triggered (owner's Muse from chat) does not count either:
    // only the cron's own trigger evidences a slot.
    expect(shouldRecordSlotEvidence("agent")).toBe(false);
    expect(shouldRecordSlotEvidence("schedule")).toBe(true);
  });

  test("evidence is judged by start time, completion may run long", () => {
    // Started 14:00 Taipei, completed 15:30 (over 60 min): the start
    // still evidences the 14:00 slot even though the completion time
    // is outside the completion window.
    expect(slotEvidenceFor(new Date("2026-12-29T07:30:00Z"))).toBeNull();
    expect(
      slotEvidenceForStart(new Date("2026-12-29T06:00:00Z"))?.toISOString(),
    ).toBe("2026-12-29T06:00:00.000Z");
    // Early dispatch and catch-up starts within tolerance count.
    expect(
      slotEvidenceForStart(new Date("2026-12-29T05:55:00Z"))?.toISOString(),
    ).toBe("2026-12-29T06:00:00.000Z");
    expect(
      slotEvidenceForStart(new Date("2026-12-29T06:25:00Z"))?.toISOString(),
    ).toBe("2026-12-29T06:00:00.000Z");
    // A start far from every slot evidences nothing.
    expect(slotEvidenceForStart(new Date("2026-12-29T09:00:00Z"))).toBeNull();
  });
});

describe("delegate degradation fallback (W-17)", () => {
  const now = new Date("2026-12-29T06:32:00Z"); // 14:32 Taipei
  const consecutive = [
    new Date("2026-12-29T00:00:00Z"), // 08:00 Taipei
    new Date("2026-12-29T06:00:00Z"), // 14:00 Taipei
  ];

  test("agent evidence needs precise slot alignment", () => {
    // 14:03 and 14:14 Taipei starts: inside the 15-minute agent
    // window (cron delay allowed).
    expect(
      slotEvidenceForStart(new Date("2026-12-29T06:03:00Z"), 15)?.toISOString(),
    ).toBe("2026-12-29T06:00:00.000Z");
    expect(
      slotEvidenceForStart(new Date("2026-12-29T06:14:00Z"), 15)?.toISOString(),
    ).toBe("2026-12-29T06:00:00.000Z");
    // 14:20 Taipei start: schedule tolerance would count it, the
    // tighter agent window does not.
    expect(slotEvidenceForStart(new Date("2026-12-29T06:20:00Z"), 15)).toBeNull();
  });

  test("two consecutive agent slots downgrade to suspected (W-18)", () => {
    expect(hasConsecutiveSlotEvidence(now, consecutive)).toBe(true);
    // Time alignment is inference, not identity: two slots only
    // downgrade to 疑似排程, not ok.
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: new Date("2026-12-29T06:20:00Z"),
        trackingSince: new Date("2026-12-26T00:00:00Z"),
        agentSlotEvidenceAt: consecutive,
      }),
    ).toBe("suspected");
    // W-19: even three (or more) consecutive agent slots stay
    // suspected — only formal schedule evidence judges ok.
    const three = [new Date("2026-12-28T18:00:00Z"), ...consecutive];
    expect(hasConsecutiveSlotEvidence(now, three, 3)).toBe(true);
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: new Date("2026-12-29T06:20:00Z"),
        trackingSince: new Date("2026-12-26T00:00:00Z"),
        agentSlotEvidenceAt: three,
      }),
    ).toBe("suspected");
    // The same slots as formal schedule evidence do judge ok.
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: new Date("2026-12-29T06:20:00Z"),
        trackingSince: new Date("2026-12-26T00:00:00Z"),
        slotEvidenceAt: three,
      }),
    ).toBe("ok");
  });

  test("single or non-consecutive agent evidence does not judge ok", () => {
    expect(hasConsecutiveSlotEvidence(now, [consecutive[1] as Date])).toBe(false);
    const skipped = [
      new Date("2026-12-28T18:00:00Z"), // 02:00 Taipei, two slots back
      new Date("2026-12-29T06:00:00Z"), // 14:00 Taipei
    ];
    expect(hasConsecutiveSlotEvidence(now, skipped)).toBe(false);
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: now,
        trackingSince: new Date("2026-12-26T00:00:00Z"),
        agentSlotEvidenceAt: skipped,
      }),
    ).toBe("overdue");
  });
});
