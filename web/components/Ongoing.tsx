"use client";
import { clock, dayName, daysBetween, entryName } from "@/lib/time";
import type { DayView, Entry } from "@/lib/types";
import { useShell } from "./Shell";
import { Kind } from "./Views";

export const finishLabel = (entry: Entry) => /^(going|heading|leaving|stepping|off|out)\b/i.test(entry.title) ? "I’m back" : "It’s over";
/** After this long it was probably forgotten, so ask for the time and don't suggest now. */
export const FORGOTTEN = 16 * 60;

/** Something begun on an earlier day. Today's own shows on the timeline. */
export function Ongoing({ entry, view }: { entry: Entry; view: DayView }) {
  const { log } = useShell();
  const so_far = daysBetween(entry.day, view.today) * 1440 + view.now_min - (entry.start_min ?? 0), forgotten = so_far > FORGOTTEN;
  return <section className="ask-row" aria-label="In progress"><Kind of={entry.category} /><div><strong>{entryName(entry)}</strong><small>Started {dayName(entry.day, view.today).toLowerCase()} at {clock(entry.start_min ?? 0)}.{forgotten ? " When did it end?" : ""}</small></div>
    <button className="btn solid" onClick={() => log({ finish: entry })}>{forgotten ? "Set the end" : finishLabel(entry)}</button></section>;
}
