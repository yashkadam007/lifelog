import type { Chapter, Entry } from "./types";

/** Days are plain "YYYY-MM-DD" strings. Dates exist only inside this file, always at UTC midnight. */
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const asDay = (date: Date) => date.toISOString().slice(0, 10);
const show = (day: string, options: Intl.DateTimeFormatOptions) => asDate(day).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });

export const addDays = (day: string, count: number) => asDay(new Date(asDate(day).getTime() + count * 864e5));
export const daysBetween = (from: string, to: string) => Math.round((asDate(to).getTime() - asDate(from).getTime()) / 864e5);
export const weekdayIndex = (day: string) => (asDate(day).getUTCDay() + 6) % 7;
export const mondayOf = (day: string) => addDays(day, -weekdayIndex(day));
export const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
export function nextMonth(day: string) {
  const first = addMonths(day, 1), last = addDays(addMonths(day, 2), -1);
  return first.slice(0, 8) + (day.slice(8) > last.slice(8) ? last.slice(8) : day.slice(8));
}
export const selectedDay = () => {
  const on = new URLSearchParams(window.location.search).get("day");
  return location.pathname === "/" && isDay(on) ? on : undefined;
};
export const addMonths = (day: string, count: number) => {
  const date = asDate(monthStart(day));
  date.setUTCMonth(date.getUTCMonth() + count);
  return asDay(date);
};
export const isDay = (text: string | null): text is string => !!text && /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(asDate(text).getTime());

export const longDay = (day: string) => show(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const shortDay = (day: string) => show(day, { weekday: "short", day: "numeric", month: "short" });
export const weekdayDay = (day: string) => show(day, { weekday: "short", day: "numeric" });
export const monthName = (day: string) => show(day, { month: "long", year: "numeric" });
export const dayMonth = (day: string) => show(day, { day: "numeric", month: "short" });
export const dayMonthYear = (day: string) => show(day, { day: "numeric", month: "short", year: "numeric" });

export function dayName(day: string, today: string) {
  const away = daysBetween(today, day);
  return away === 0 ? "Today" : away === -1 ? "Yesterday" : away === 1 ? "Tomorrow" : show(day, { weekday: "long" });
}

/** The next Saturday, say, counting today. 0 is Monday. */
export const comingWeekday = (today: string, index: number) => addDays(today, (index - weekdayIndex(today) + 7) % 7);
export const weekdayName = (day: string) => show(day, { weekday: "long" });
/** "Mar" for "2026-03". A plain year stays as it is. */
export const periodName = (label: string) => label.length === 7 ? show(`${label}-01`, { month: "short" }) : label;

export function awayText(day: string, today: string) {
  const away = daysBetween(day, today);
  if (away <= 1) return away === 0 ? "today" : away === 1 ? "yesterday" : away === -1 ? "tomorrow" : `in ${-away} days`;
  if (away < 14) return `${away} days ago`;
  if (away < 60) return `${Math.floor(away / 7)} weeks ago`;
  return away < 730 ? `${Math.floor(away / 30.44)} months ago` : `${Math.floor(away / 365.25)} years ago`;
}

export function dateRange(start: string, end: string | null) {
  if (!end) return `${dayMonthYear(start)} – now`;
  if (start === end) return dayMonthYear(start);
  if (start.slice(0, 7) === end.slice(0, 7)) return `${Number(start.slice(8))} – ${dayMonthYear(end)}`;
  return `${start.slice(0, 4) === end.slice(0, 4) ? dayMonth(start) : dayMonthYear(start)} – ${dayMonthYear(end)}`;
}

/** "19 to 26 December". The year only shows when it isn't this one. */
export function span(start: string, end: string | null, today: string) {
  const year = (day: string) => day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`;
  const name = (day: string) => show(day, { day: "numeric", month: "long" }) + year(day);
  if (!end) return `since ${name(start)}`;
  if (start === end) return name(start);
  if (start.slice(0, 7) === end.slice(0, 7)) return `${Number(start.slice(8))} to ${name(end)}`;
  return `${show(start, { day: "numeric", month: "short" })}${start.slice(0, 4) === end.slice(0, 4) ? "" : year(start)} to ${name(end)}`;
}
export const fullDay = (day: string, today: string) => show(day, { weekday: "long", day: "numeric", month: "long", ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) });
export const weekdayShort = (day: string) => show(day, { weekday: "short" });
/** "December", or "December 2024" in another year. */
export const monthOf = (day: string, today: string) => show(day, { month: "long", ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) });
export const daysFrom = (start: string, count: number) => Array.from({ length: count }, (_, i) => addDays(start, i));
export const daysInMonth = (month: string) => daysBetween(`${month}-01`, addMonths(`${month}-01`, 1));

export function clock(minutes: number, withHalf = true) {
  const m = ((minutes % 1440) + 1440) % 1440;
  const hour = Math.floor(m / 60);
  return `${hour % 12 || 12}:${String(m % 60).padStart(2, "0")}${withHalf ? (hour < 12 ? " AM" : " PM") : ""}`;
}
export const hourLabel = (hour: number) => `${hour % 12 || 12} ${hour % 24 < 12 ? "AM" : "PM"}`;

export function clockRange(start: number, end: number | null) {
  if (end === null) return clock(start);
  const sameHalf = Math.floor(start / 720) === Math.floor(end / 720);
  return `${clock(start, !sameHalf)} – ${clock(end)}`;
}

export function duration(minutes: number) {
  const m = Math.round(minutes), hours = Math.floor(m / 60);
  if (!hours) return `${m} min`;
  return m % 60 ? `${hours} h ${m % 60} m` : `${hours} h`;
}
export const hoursText = (minutes: number) => `${minutes >= 600 ? Math.round(minutes / 60) : Math.round(minutes / 6) / 10} h`;
export const km = (value: number) => `${Math.round(value * 10) / 10} km`;

/** For <input type="time">. */
export const toInput = (minutes: number | null) => minutes === null ? "" : `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
export const fromInput = (text: string) => /^\d{2}:\d{2}/.test(text) ? Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5)) : null;

export function entryWhen(entry: Pick<Entry, "start_min" | "end_min" | "minutes" | "part_of_day"> & { status?: string }) {
  if (entry.status === "ongoing" && entry.start_min !== null) return `since ${clock(entry.start_min)}`;
  if (entry.start_min !== null) return clockRange(entry.start_min, entry.end_min);
  const part = entry.part_of_day && entry.part_of_day[0].toUpperCase() + entry.part_of_day.slice(1);
  return [part ?? "Any time", entry.minutes && duration(entry.minutes)].filter(Boolean).join(" · ");
}

export const entryName = (entry: Entry) =>
  entry.place && !entry.title.toLowerCase().includes(entry.place.name.toLowerCase())
    ? `${entry.title} · ${entry.place.name}` : entry.title;

/** "day 6 of 9" for trips, "week 14 of 18" for anything longer than three weeks. */
export function progress(chapter: Chapter, day: string) {
  const done = daysBetween(chapter.start_day, day) + 1;
  const total = chapter.end_day ? daysBetween(chapter.start_day, chapter.end_day) + 1 : null;
  if (total !== null && total <= 21) return `day ${done} of ${total}`;
  const week = Math.ceil(done / 7);
  return total ? `week ${week} of ${Math.ceil(total / 7)}` : `week ${week}`;
}
