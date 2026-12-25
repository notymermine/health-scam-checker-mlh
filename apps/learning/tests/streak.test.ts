import { describe, expect, it } from "vitest";
import { deriveStreak, localDateKey, recordActivity } from "../src/streak";

const at = (year: number, month: number, day: number) => () => new Date(year, month - 1, day, 12);

describe("calendar-day streaks", () => {
  it("counts multiple same-day completions once", () => {
    const dates = recordActivity(recordActivity([], at(2026, 11, 7)), at(2026, 11, 7));
    expect(dates).toEqual(["2026-11-07"]);
    expect(deriveStreak(dates, at(2026, 11, 7))).toEqual({ count: 1, practicedToday: true });
  });

  it("extends on the next date and restarts after a missed date", () => {
    expect(deriveStreak(["2026-11-06", "2026-11-07"], at(2026, 11, 7))).toEqual({ count: 2, practicedToday: true });
    expect(deriveStreak(["2026-11-05"], at(2026, 11, 7))).toEqual({ count: 0, practicedToday: false });
    expect(deriveStreak(["2026-11-05", "2026-11-07"], at(2026, 11, 7))).toEqual({ count: 1, practicedToday: true });
  });

  it("handles month and year boundaries as consecutive local dates", () => {
    expect(deriveStreak(["2026-11-30", "2026-12-01"], at(2026, 12, 1)).count).toBe(2);
    expect(deriveStreak(["2026-12-31", "2027-01-01"], at(2027, 1, 1)).count).toBe(2);
    expect(localDateKey(new Date(2027, 0, 1, 0, 5))).toBe("2027-01-01");
  });

  it("does not count reopening as activity", () => {
    expect(deriveStreak([], at(2026, 11, 7))).toEqual({ count: 0, practicedToday: false });
  });
});
