import { describe, expect, it } from "vitest";
import { readHandoff, readPlanLink } from "./handoff";
import { defaults } from "./projection";
import { dayStamp, nextCheck, readReminder, reminderFile, reminderLink, reminderName } from "./reminder";
import { defaultSettings, type SavedPlan } from "./storage";

const at = (year: number, month: number, day: number, hour = 12) => new Date(year, month - 1, day, hour).getTime();
const PAGE = "https://example.test/";
const plan: SavedPlan = {
  id: "3f2a-1",
  name: "Retire; at 60, “maybe” \\ sooner & später",
  savedAt: at(2026, 12, 27, 15),
  settings: {
    ...defaultSettings,
    values: { ...defaults, spend: 9_000 },
    ages: { you: 60, partner: 58 },
    extras: { ...defaultSettings.extras, incomes: [{ name: "Pension, his", monthly: 2_000, from: 6, to: null, rises: true }] }
  }
};
const saved = (savedAt: number) => ({ ...plan, savedAt });
const open = (link: string) => readReminder(readPlanLink("", link));
/** A calendar file's lines, with the folded ones joined again. */
const linesOf = (file: string) => file.replace(/\r\n /g, "").split("\r\n");
const now = at(2026, 12, 28);

describe("a reminder's link", () => {
  it("brings back the plan, its name and the day it was saved", () => {
    expect(open(reminderLink(plan, now))).toEqual({ ...plan, savedAt: at(2026, 12, 27, 0) });
  });

  it("keeps everything after the #, out of what's sent to the web host, and isn't taken for BracketWise's", () => {
    const link = reminderLink(plan, now);
    expect(new URL(link, PAGE).search).toBe("");
    expect(readHandoff(readPlanLink("", link))).toBeNull();
    expect(readReminder(readPlanLink(link.replace("#", "?"), ""))).toBeNull();
  });

  it("isn't found in other links, or with a day that doesn't exist", () => {
    expect(open("")).toBeNull();
    expect(open("#p=1000000")).toBeNull();
    for (const day of ["2026-02-30", "2026-13-01", "soon", "0026-01-01", ""]) expect(open(`#p=1000000&saved=${day}`)).toBeNull();
    expect(open("#p=1000000&saved=2026-02-28")).toMatchObject({ id: "reminder", name: "Your plan" });
  });

  it("counts from today when nobody knows when the plan was saved", () => {
    for (const unknown of [0, at(2090, 1, 1)]) expect(open(reminderLink(saved(unknown), now))?.savedAt).toBe(at(2026, 12, 28, 0));
  });
});

describe("the next yearly check", () => {
  const next = (savedAt: number, today: number) => dayStamp(nextCheck(saved(savedAt), today).getTime());

  it("is a year after saving, or the next time that day comes round", () => {
    expect(next(at(2026, 12, 27), at(2026, 12, 27))).toBe("2027-12-27");
    expect(next(at(2026, 1, 5), at(2026, 12, 27))).toBe("2027-01-05");
    expect(next(at(2020, 6, 1), at(2026, 5, 1))).toBe("2026-06-01");
    expect(next(at(2020, 6, 1), at(2026, 6, 1))).toBe("2027-06-01");
  });

  it("goes by February 28 for a plan saved on the 29th, since a yearly event on the 29th skips three years in four", () => {
    expect(next(at(2024, 2, 29), at(2024, 3, 1))).toBe("2025-02-28");
    expect(next(at(2024, 2, 29), at(2027, 3, 1))).toBe("2028-02-28");
  });
});

describe("the calendar file", () => {
  const file = reminderFile(plan, PAGE, now);
  const lines = linesOf(file);

  it("is a yearly all-day event with an alert and the link", () => {
    for (const line of [
      "DTSTART;VALUE=DATE:20271227",
      "DTEND;VALUE=DATE:20271228",
      "RRULE:FREQ=YEARLY",
      "TRIGGER:PT9H",
      "UID:longview-3f2a-1@portfolio-longevity",
      `URL:${PAGE}${reminderLink(plan, now)}`
    ]) expect(lines).toContain(line);
    expect(lines.find(line => line.startsWith("DTSTAMP:"))).toMatch(/^DTSTAMP:\d{8}T\d{6}Z$/);
    expect(lines.find(line => line.startsWith("DESCRIPTION:Have"))).toContain(`\\n\\n${PAGE}#p=`);
  });

  it("escapes a name so it can't end the line or start another part", () => {
    expect(lines).toContain("SUMMARY:Is “Retire\\; at 60\\, “maybe” \\\\ sooner & später” on track?");
  });

  it("keeps every line to 75 bytes without splitting a character", () => {
    for (const line of file.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(file).not.toMatch(/[^\r]\n/);
    expect(file.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("updates the event when it's added again", () => {
    const sequence = (text: string) => Number(/SEQUENCE:(\d+)/.exec(text)?.[1]);
    const later = reminderFile(plan, PAGE, now + 60_000);
    expect(sequence(later)).toBeGreaterThan(sequence(file));
    expect(sequence(later)).toBeLessThan(2 ** 31);
  });

  it("has a file name any computer takes", () => {
    expect(reminderName(plan)).toBe("longview-check-retire-at-60-maybe-sooner-später.ics");
    expect(reminderName({ ...plan, name: "!!!" })).toBe("longview-check-plan.ics");
  });
});
