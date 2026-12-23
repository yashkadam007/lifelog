"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import type { Entry, EntryValues } from "@/lib/types";
import { Dialog } from "./Dialog";
import { useShell } from "./Shell";
import { useAct } from "./Views";

/** What to bring along when an entry is logged again from favourites. */
export function Pin({ entry, close }: { entry: Entry; close: () => void }) {
  const { toast } = useShell(), act = useAct();
  const [fields, setFields] = useState(entry.reuse ?? []);
  const save = async (reuse: string[] | null) => {
    if (await act(() => api(`/entries/${entry.id}`, "PATCH", { reuse, expected: entry.updated_at }))) { close(); toast({ text: reuse ? "Saved favourite. It shows when you log." : "Removed from favourites" }); }
  };
  const choices: [string, string, unknown][] = [["place", "Place", entry.place], ["people", "People", entry.people.length], ["foods", "Food", entry.foods.length], ["duration", "Duration", entry.minutes], ["time", "Start time", entry.start_min !== null], ["distance", "Distance", entry.distance_km], ["note", "Note", entry.note]];
  return <Dialog title="Favourite" close={close} action={<button type="button" className="btn solid" onClick={() => save(fields)}>Save favourite</button>}>
    <p>The title and category always come along. Pick anything else that is usually the same.</p>
    <div className="wrap">{choices.filter(([, , available]) => available).map(([id, label]) => <button type="button" key={id} className="chip" aria-pressed={fields.includes(id)} onClick={() => setFields(fields.includes(id) ? fields.filter((f) => f !== id) : [...fields, id])}>{label}</button>)}</div>
    {entry.reuse && <button type="button" className="lk bad" onClick={() => save(null)}>Remove from favourites</button>}
  </Dialog>;
}

export function reuse(e: Entry, day: string, today: string): EntryValues {
  const use = (key: string) => e.reuse?.includes(key);
  const start = use("time") ? e.start_min : null,
    length = use("duration") ? e.minutes : null;
  return {
    title: e.title,
    category: e.category,
    activity: e.activity,
    day,
    status: day > today ? "planned" : "happened",
    start_min: start,
    end_min: start !== null && length ? start + length : null,
    duration_min: start === null ? length : null,
    part_of_day: null,
    place: use("place") ? (e.place?.path.join(", ") ?? null) : null,
    people: use("people") ? e.people : [],
    foods: use("foods") ? e.foods : [],
    distance_km: use("distance") ? e.distance_km : null,
    note: use("note") ? e.note : "",
  };
}
