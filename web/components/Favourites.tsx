"use client";
import { useState } from "react";
import { api, announceChange, useApi } from "@/lib/api";
import { entryName } from "@/lib/time";
import type { Entry, EntryValues } from "@/lib/types";
import { useShell } from "./Shell";

export function Pin({ entry }: { entry: Entry }) {
  const { toast } = useShell();
  const [fields, setFields] = useState(entry.reuse ?? []);
  const save = async (reuse: string[] | null) => {
    try {
      await api(`/entries/${entry.id}`, "PATCH", { reuse, expected: entry.updated_at });
      announceChange();
      toast({ text: reuse ? "Saved favourite" : "Removed favourite" });
    } catch (e) {
      toast({ text: (e as Error).message });
    }
  };
  const choices: [string, string, unknown][] = [
    ["place", "Place", entry.place],
    ["people", "People", entry.people.length],
    ["foods", "Food", entry.foods.length],
    ["duration", "Duration", entry.minutes],
    ["time", "Start time", entry.start_min !== null],
    ["distance", "Distance", entry.distance_km],
    ["note", "Note", entry.note],
  ];
  return (
    <details className="panel review">
      <summary>{entry.reuse ? "Manage favourite" : "Pin as favourite"}</summary>
      <p>Reuse the title, category and activity. Choose any other details to include in the preview.</p>
      <div className="row">
        {choices
          .filter(([, , available]) => available)
          .map(([id, label]) => (
            <label key={id} className="chip">
              <input
                type="checkbox"
                checked={fields.includes(id)}
                onChange={(e) => setFields(e.target.checked ? [...fields, id] : fields.filter((f) => f !== id))}
              />{" "}
              {label}
            </label>
          ))}
      </div>
      <div className="row">
        <button className="link" onClick={() => save(fields)}>
          Save favourite
        </button>
        {entry.reuse && (
          <button className="link danger" onClick={() => save(null)}>
            Unpin
          </button>
        )}
      </div>
    </details>
  );
}

export function Favourites({ day, today }: { day: string; today: string }) {
  const { log } = useShell();
  const { data } = useApi<Entry[]>("/favourites");
  if (!data?.length) return null;
  return (
    <div className="row">
      <small>Favourites</small>
      {data.map((e) => (
        <button key={e.id} className={`chip c-${e.category}`} onClick={() => log({ day, template: reuse(e, day, today) })}>
          <i className={`dot c-${e.category}`} />
          {entryName(e)}
        </button>
      ))}
    </div>
  );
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
