import { describe, expect, it } from "vitest";
import { utcToZonedParts, zonedTimeToUtc } from "./timezone";

describe("zonedTimeToUtc", () => {
  it("converts wall-clock time in a zone to UTC", () => {
    expect(zonedTimeToUtc("2026-01-15", "09:30", "America/New_York").toISOString()).toBe("2026-01-15T14:30:00.000Z");
    expect(zonedTimeToUtc("2026-07-15", "09:30", "America/New_York").toISOString()).toBe("2026-07-15T13:30:00.000Z");
    expect(zonedTimeToUtc("2026-07-15", "09:30", "Asia/Kolkata").toISOString()).toBe("2026-07-15T04:00:00.000Z");
    expect(zonedTimeToUtc("2026-07-15", "09:30", "UTC").toISOString()).toBe("2026-07-15T09:30:00.000Z");
  });

  it("handles the day boundary and DST changes", () => {
    expect(zonedTimeToUtc("2026-03-01", "00:15", "Pacific/Auckland").toISOString()).toBe("2026-02-28T11:15:00.000Z");
    // 02:30 does not exist in New York on 8 March 2026; it resolves after the jump.
    expect(zonedTimeToUtc("2026-03-08", "02:30", "America/New_York").toISOString()).toBe("2026-03-08T07:30:00.000Z");
    expect(zonedTimeToUtc("2026-03-08", "03:30", "America/New_York").toISOString()).toBe("2026-03-08T07:30:00.000Z");
  });

  it("round-trips with utcToZonedParts", () => {
    const instant = new Date("2026-10-25T00:45:00Z");
    for (const zone of ["Europe/London", "Europe/Berlin", "Australia/Sydney", "America/Los_Angeles"]) {
      const { date, time } = utcToZonedParts(instant, zone);
      expect(zonedTimeToUtc(date, time, zone).toISOString()).toBe(instant.toISOString());
    }
  });
});
