import type { PlanLink } from "./handoff";
import { cleanName, settingsFromUrl, settingsToPrivateUrl, type SavedPlan } from "./storage";

/**
 * A yearly calendar event that brings someone back to check a plan. Its link carries the whole plan, with its name and
 * when it was saved, so it works even after the browser has cleared the plan. All of it comes after "#", which browsers
 * never send to the web host.
 */
const LINK_KEYS = { saved: "saved", name: "name", id: "plan" } as const;

const two = (n: number) => String(n).padStart(2, "0");

/** A day where the reader is, as "2026-12-27". */
export function dayStamp(time: number): string {
  const day = new Date(time);
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

/** The start of a day written that way, or null when there's no such day. */
function readDay(text: string | null): number | null {
  const [, year, month, day] = /^([12]\d{3})-(\d\d)-(\d\d)$/.exec(text ?? "") ?? [];
  if (year === undefined) return null;
  const time = new Date(Number(year), Number(month) - 1, Number(day)).getTime();
  return dayStamp(time) === text ? time : null;
}

/** When a plan's years count from: the day it was saved, or today when that isn't known. */
const startOf = ({ savedAt }: SavedPlan, now: number) => (savedAt > 0 ? Math.min(savedAt, now) : now);

/** The part of a reminder's link after the page's address. */
export function reminderLink(plan: SavedPlan, now: number): string {
  const params = new URLSearchParams(settingsToPrivateUrl(plan.settings).slice(1));
  params.set(LINK_KEYS.saved, dayStamp(startOf(plan, now)));
  params.set(LINK_KEYS.name, plan.name);
  params.set(LINK_KEYS.id, plan.id);
  return `#${params}`;
}

/** The plan a reminder's link brings back to check. Null for every other link. */
export function readReminder({ query, isPrivate }: PlanLink): SavedPlan | null {
  const params = new URLSearchParams(query);
  const savedAt = readDay(params.get(LINK_KEYS.saved));
  if (!isPrivate || savedAt === null) return null;
  return {
    id: params.get(LINK_KEYS.id) || "reminder",
    name: cleanName(params.get(LINK_KEYS.name) ?? "") || "Your plan",
    savedAt,
    settings: settingsFromUrl(query)
  };
}

/** The first time the day comes round after today. A plan saved on February 29 goes by the 28th, which every year has. */
export function nextCheck(plan: SavedPlan, now: number): Date {
  const start = new Date(startOf(plan, now));
  const month = start.getMonth();
  const day = month === 1 ? Math.min(28, start.getDate()) : start.getDate();
  const thisYear = new Date(now).getFullYear();
  const next = new Date(Math.max(thisYear, start.getFullYear() + 1), month, day);
  return next.getTime() > now ? next : new Date(thisYear + 1, month, day);
}

const escapeText = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");

/** Calendar files keep lines to 75 bytes: a longer one goes on in the next, after a space. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let folded = "";
  let bytes = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      folded += "\r\n ";
      bytes = 1;
    }
    folded += character;
    bytes += size;
  }
  return folded;
}

/**
 * The calendar file: an all-day event every year, with an alert at 9 in the morning. `page` is the address of this page.
 * Adding a plan's reminder again updates the event instead of making another.
 */
export function reminderFile(plan: SavedPlan, page: string, now: number): string {
  const first = nextCheck(plan, now);
  const compact = (day: Date) => dayStamp(day.getTime()).replace(/-/g, "");
  const link = page + reminderLink(plan, now);
  const title = `Is “${plan.name}” on track?`;
  const notes = [
    "Have your savings total and monthly spending ready, then open this link:",
    link,
    "The link carries the plan itself, so it works even if your browser has cleared it. Anyone who has the link can see the plan."
  ].join("\n\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Longview//Yearly check//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:longview-${plan.id.replace(/[^\w-]/g, "")}@portfolio-longevity`,
    `SEQUENCE:${Math.floor(now / 1000)}`,
    `DTSTAMP:${new Date(now).toISOString().replace(/[-:]|\.\d+/g, "")}`,
    `DTSTART;VALUE=DATE:${compact(first)}`,
    `DTEND;VALUE=DATE:${compact(new Date(first.getFullYear(), first.getMonth(), first.getDate() + 1))}`,
    "RRULE:FREQ=YEARLY",
    "TRANSP:TRANSPARENT",
    `SUMMARY:${escapeText(title)}`,
    `DESCRIPTION:${escapeText(notes)}`,
    `URL:${link}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeText(title)}`,
    "TRIGGER:PT9H",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    ""
  ].map(fold).join("\r\n");
}

/** "longview-check-retire-at-60.ics" */
export const reminderName = ({ name }: SavedPlan): string =>
  `longview-check-${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "plan"}.ics`;
