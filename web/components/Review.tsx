"use client";
import Link from "next/link";
import { useState } from "react";
import { announceChange, api, useApi } from "@/lib/api";
import { addDays, dayMonthYear, entryName, entryWhen, km, shortDay } from "@/lib/time";
import type { DayView, Entry } from "@/lib/types";
import { useShell } from "./Shell";
import { Confirm } from "./Spine";
import { count, Kind, useAct, useEntryChange } from "./Views";

type Pair = { manual: Entry; synced: Entry };

export function WorkoutMatches({ view }: { view: DayView }) {
  const { data, error } = useApi<Pair[]>("/workout-matches");
  const { toast } = useShell(), act = useAct();
  const [busy, setBusy] = useState(false);
  const matches = data?.filter((p) => view.day === view.today || p.manual.day === view.day);
  if (error) return <p className="bad">Could not check workout matches: {error}</p>;
  if (!matches?.length) return null;
  const decide = async ({ manual, synced }: Pair, merge: boolean) => {
    const choice = { manual: manual.id, synced: synced.id, merge };
    setBusy(true);
    await act(async () => {
      await api("/workout-matches", "POST", choice);
      toast({ text: merge ? "Kept Fitlog facts and combined your notes" : "Kept both workouts", undo: async () => { await api("/workout-matches/undo", "POST", choice); announceChange(); } });
    });
    setBusy(false);
  };
  return <section className="asks"><h2>{count(matches.length, "workout")} may be logged twice</h2>
    <p className="dim">Both count until you merge them. Merging keeps Fitlog’s time and distance, plus your notes, people and place.</p>
    {matches.map((pair) => <div className="ask-row" key={pair.manual.id + pair.synced.id}><div><small>{dayMonthYear(pair.manual.day)}</small>
      {[pair.manual, pair.synced].map((e) => <Link key={e.id} href={`/entry/?id=${e.id}`}>{e.source === "manual" ? "You" : "Fitlog"}: {entryName(e)}, {entryWhen(e)}{e.distance_km ? `, ${km(e.distance_km)}` : ""}</Link>)}</div>
      <div className="acts"><button className="btn solid" disabled={busy} onClick={() => decide(pair, true)}>Merge</button><button className="btn" disabled={busy} onClick={() => decide(pair, false)}>Keep both</button></div></div>)}
  </section>;
}

/** Plans from earlier days that nobody confirmed. Today's own are asked about on the timeline. */
export function Unconfirmed({ view }: { view: DayView }) {
  const change = useEntryChange();
  const plans = view.awaiting.filter((e) => e.status === "planned" && e.day < view.day);
  if (view.day !== view.today || !plans.length) return null;
  return <section className="asks"><h2>Did {plans.length === 1 ? "this" : "these"} happen?</h2>{plans.map((e) => <div className="ask-row" key={e.id}><Kind of={e.category} /><div><Link href={`/entry/?id=${e.id}`}><strong>{entryName(e)}</strong></Link><small>{shortDay(e.day)}, {entryWhen(e)}</small></div>
    <Confirm entry={e} /><button className="lk" onClick={() => change(e, { day: addDays(view.today, 1) }, "Moved to tomorrow")}>Tomorrow</button></div>)}</section>;
}
