// Single source of truth for the scheduled Gmail refresh (W-10).
//
// The actual timer is the cron job named by `cronJobId`; this config is
// the in-space record of that schedule, and every UI string about the
// schedule is generated from it — no other file restates the interval
// or the times. Changing the schedule means updating the cron job and
// this file together, in the same edit.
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
