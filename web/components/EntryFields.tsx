"use client";
import { useId, useState } from "react";
import { fromInput, toInput } from "@/lib/time";
import { type AppStatus, type EntryValues, type PartOfDay } from "@/lib/types";

const PARTS: [PartOfDay | null, string][] = [[null, "Any time"], ["morning", "Morning"], ["afternoon", "Afternoon"], ["evening", "Evening"]];

/** A comma-separated list that keeps what is typed until the field is left. */
function Names({ label, value, change, suggestions, placeholder }: { label: string; value: string[]; change: (names: string[]) => void; suggestions?: string[]; placeholder: string }) {
  const [typing, setTyping] = useState<string | null>(null);
  const read = (text: string) => text.split(",").map((n) => n.trim()).filter(Boolean);
  const id = useId();
  const text = typing ?? value.join(", ");
  const before = text.includes(",") ? text.slice(0, text.lastIndexOf(",") + 1) + " " : "";
  return <>
    <input aria-label={label} list={suggestions ? id : undefined} value={text} placeholder={placeholder}
      onChange={(e) => { setTyping(e.target.value); change(read(e.target.value)); }} onBlur={() => setTyping(null)} />
    {suggestions && <datalist id={id}>{suggestions.filter((s) => !value.includes(s)).map((s) => <option key={s} value={before + s} />)}</datalist>}
  </>;
}

export type Detail = "what" | "day" | "time" | "distance" | "place" | "people" | "foods" | "note";

export function EntryFields({ values, change, guessed = [], locked = false, status, only }: {
  values: EntryValues; change: (next: Partial<EntryValues>) => void; guessed?: string[];
  /** Synced entries: the source owns what, when and how far. */
  locked?: boolean; status?: AppStatus;
  /** Show the editor for one detail. */
  only?: Detail | null;
}) {
  const [exact, setExact] = useState(values.start_min !== null);
  const timed = values.start_min !== null || exact;
  const places = useId();
  const has = (detail: Detail) => !only || only === detail;
  const guess = (field: string) => guessed.includes(field) && <span className="guess">guessed</span>;
  const setExactTime = (on: boolean) => {
    setExact(on);
    if (!on) change({ start_min: null, end_min: null, duration_min: values.start_min !== null && values.end_min !== null ? values.end_min - values.start_min : values.duration_min });
  };
  const setStart = (text: string) => {
    const start = fromInput(text);
    const length = values.start_min !== null && values.end_min !== null ? values.end_min - values.start_min : values.duration_min;
    change({ start_min: start, end_min: start !== null && length ? start + length : null, duration_min: start === null ? length : null, part_of_day: null });
  };
  const setEnd = (text: string) => {
    const end = fromInput(text);
    if (values.start_min === null) return;
    change({ end_min: end === null ? null : end > values.start_min ? end : end + 1440, duration_min: null });
  };
  return (
    <div className="fields">
      {!locked && <>
        {has("what") && <><div className="field"><span>What</span><input aria-label="What" value={values.title} maxLength={160} onChange={(e) => change({ title: e.target.value })} />{guess("title")}</div>
        <div className="field"><span>Kind</span>
          <select aria-label="Category" className={`kind c-${values.category}`} value={values.category} onChange={(e) => change({ category: e.target.value })}>
            {status?.categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>{guess("category")}
        </div></>}
        {has("day") && <div className="field"><span>Day</span><input aria-label="Day" type="date" required value={values.day} onChange={(e) => e.target.value && change({ day: e.target.value })} />{guess("day")}</div>}
        {has("time") && <div className="field when"><span>When</span>
          <div>
            {timed ? <div className="times">
              <input aria-label="Start time" type="time" value={toInput(values.start_min)} onChange={(e) => setStart(e.target.value)} /><i>to</i>
              <input aria-label="End time" type="time" disabled={values.start_min === null} value={toInput(values.end_min)} onChange={(e) => setEnd(e.target.value)} />
              {values.end_min !== null && values.end_min > 1440 && <small>next day</small>}
              <button type="button" className="lk" onClick={() => setExactTime(false)}>No set time</button>
            </div> : <div className="times">
              {PARTS.map(([part, name]) => <button type="button" key={name} className="chip" aria-pressed={values.part_of_day === part} onClick={() => change({ part_of_day: part })}>{name}</button>)}
              <button type="button" className="lk" onClick={() => setExactTime(true)}>Set exact time</button>
              <label className="minutes">for <input aria-label="Minutes" type="number" inputMode="numeric" min={1} max={1440} value={values.duration_min ?? ""} placeholder="–" onChange={(e) => change({ duration_min: Number(e.target.value) || null })} /> min</label>
            </div>}
          </div>{guess("time")}
        </div>}
        {(only ? only === "distance" : values.category === "exercise" || values.distance_km !== null) && <div className="field"><span>Distance</span>
          <label className="minutes"><input aria-label="Distance in km" type="number" inputMode="decimal" step="any" min={0} value={values.distance_km ?? ""} placeholder="–" onChange={(e) => change({ distance_km: Number(e.target.value) || null })} /> km</label>
        </div>}
      </>}
      {has("place") && <div className="field"><span>Where</span><input aria-label="Where" list={places} value={values.place ?? ""} placeholder="Place, city" maxLength={160} onChange={(e) => change({ place: e.target.value || null })} />{guess("place")}
        <datalist id={places}>{status?.places.map((p) => <option key={p} value={p} />)}</datalist></div>}
      {has("people") && <div className="field"><span>With</span><Names label="With" value={values.people} change={(people) => change({ people })} suggestions={status?.people} placeholder="Names, separated by commas" /></div>}
      {(only ? only === "foods" : values.category === "food" || values.foods.length > 0) && <div className="field"><span>Ate</span><Names label="Ate" value={values.foods} change={(foods) => change({ foods })} placeholder="Dishes, separated by commas" /></div>}
      {has("note") && <div className="field note"><span>Note</span><textarea aria-label="Note" rows={values.note.length > 80 ? 4 : 1} maxLength={5000} value={values.note} placeholder="Anything to remember" onChange={(e) => change({ note: e.target.value })} /></div>}
    </div>
  );
}
