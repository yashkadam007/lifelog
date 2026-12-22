"use client";
import { clock, dayName, daysBetween, duration, entryName } from "@/lib/time";
import type { DayView, Entry } from "@/lib/types";
import { useShell } from "./Shell";

export const finishLabel = (entry: Entry) => /^(going|heading|leaving|stepping|off|out)\b/i.test(entry.title) ? "I’m back" : "It’s over";
/** After this long it was probably forgotten, so ask for the time and don't suggest now. */
export const FORGOTTEN = 16 * 60;

export function Ongoing({ entry, view }: { entry: Entry; view: DayView }) {
  const { log } = useShell();
  const so_far = daysBetween(entry.day, view.today) * 1440 + view.now_min - (entry.start_min ?? 0);
  const since = `${entry.day === view.today ? "" : `${dayName(entry.day, view.today).toLowerCase()} `}${clock(entry.start_min ?? 0)}`;
  return <section className="running" aria-label="In progress">
    <i className={`dot c-${entry.category}`} />
    <div><strong>{entryName(entry)}</strong><small>{so_far > FORGOTTEN ? `Started ${since}. When did it end?` : `since ${since}${so_far > 0 ? ` · ${duration(so_far)}` : ""}`}</small></div>
    <button className="primary" onClick={() => log({ finish: entry })}>{so_far > FORGOTTEN ? "Set the end" : finishLabel(entry)}</button>
  </section>;
}
