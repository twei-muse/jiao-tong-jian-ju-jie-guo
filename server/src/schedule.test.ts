import { describe, expect, test } from "bun:test";
import {
  REFRESH_CRON_SPEC,
  REFRESH_SCHEDULE,
  REFRESH_SCHEDULE_LABEL,
  isOnSchedule,
  nextRefreshRun,
  refreshTimes,
  scheduleHealth,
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
      }),
    ).toBe("unknown");
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: new Date("2026-12-29T06:00:00Z"), // 14:00 Taipei
        lastScheduledOnSchedule: true,
        lastSuccessAt: new Date("2026-12-29T06:01:00Z"),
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
      }),
    ).toBe("overdue");
    // No recorded run yet and the last success is stale: overdue.
    expect(
      scheduleHealth({
        now,
        lastScheduledAt: null,
        lastScheduledOnSchedule: null,
        lastSuccessAt: new Date("2026-12-28T23:00:00Z"),
      }),
    ).toBe("overdue");
  });
});
