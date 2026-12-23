"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { addDays, duration, km, entryName, shortDay } from "@/lib/time";
import type { RangeView, TaskList, Entry } from "@/lib/types";
import { useShell } from "./Shell";
import { PersonChip, Shares, Problem } from "./Views";
import { TaskRow } from "./Tasks";

export function WeekReview({ view }: { view: RangeView }) {
  const { kind, status } = useShell();
  const [open, setOpen] = useState(false);
  const { data, error } = useApi<TaskList>(open ? "/tasks" : null);
  const { summary, start, end, today } = view;
  const happened = view.entries.filter((e) => e.status === "happened");
  const logged = summary.logged_days;
  const highlights = happened.filter((e) => e.starred);
  const workouts = happened.filter((e) => e.category === "exercise" || e.source === "fitlog");
  const plans = view.entries.filter((e) => e.status === "planned" || e.status === "ongoing");
  const inWeek = (d?: string | null) => !!d && d >= start && d <= end;
  const waiting = data?.open.filter((t) => inWeek(t.day) || inWeek(t.deadline)) ?? view.tasks;
  const done = data?.done.filter((t) => inWeek(t.done_day));
  const next = addDays(end, 1);
  const rows = Object.entries(summary.category_minutes)
    .map(([key, value]) => ({ key, name: kind(key), value }))
    .sort((a, b) => b.value - a.value);
  const links = (entries: Entry[]) =>
    entries.map((e) => (
      <Link key={e.id} className="line" href={`/entry/?id=${e.id}`}>
        <small>{shortDay(e.day)}</small>
        <span>{[entryName(e), e.distance_km && km(e.distance_km), e.minutes && duration(e.minutes)].filter(Boolean).join(" · ")}</span>
      </Link>
    ));
  return (
    <details className="panel review" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        Weekly review
        <small>
          {logged} of 7 days logged · {duration(summary.logged_minutes)} · {workouts.length} {workouts.length === 1 ? "workout" : "workouts"} · {highlights.length} {highlights.length === 1 ? "highlight" : "highlights"}
        </small>
      </summary>
      {open && (
        <>
          <Problem text={error} />
          <div className="review-grid">
            <section>
              <h2>Highlights</h2>
              {highlights.length ? links(highlights) : <p className="hint">Star entries in Review day to see them here.</p>}
              <h2>Workouts</h2>
              {workouts.length ? links(workouts) : <p className="hint">No workouts logged this week.</p>}
              {summary.trip_days > 0 && <p>{summary.trip_days} {summary.trip_days === 1 ? "day" : "days"} on trips</p>}
              <h2>People</h2>
              {summary.people.length ? (
                <div className="row">
                  {summary.people.map(([name, n]) => (
                    <PersonChip key={name} name={name} count={n} />
                  ))}
                </div>
              ) : (
                <p className="hint">No companions logged.</p>
              )}
            </section>
            <section>
              <h2>Time by category</h2>
              {rows.length ? <Shares rows={rows} show={duration} /> : <p className="hint">No durations recorded.</p>}
              <p className="hint">
                Only completed entries count. Overlaps count once in total time.{" "}
                {status?.preferences.overlap === "both"
                  ? "Each category gets the full overlap."
                  : "Categories share overlapping time."}{" "}
                Missing days may be unlogged.
              </p>
              {!!happened.length && (
                <details>
                  <summary>All completed entries · {happened.length}</summary>
                  {links(happened)}
                </details>
              )}
              <h2>
                To-dos · {waiting.length} open{done ? ` · ${done.length} completed` : ""}
              </h2>
              <small>Open tasks planned or due this week.</small>
              {waiting.map((t) => (
                <TaskRow key={t.id} task={t} today={today} />
              ))}
              {!!plans.length && (
                <>
                  <h2>Plans and unfinished activities</h2>
                  {links(plans)}
                </>
              )}
            </section>
          </div>
          <div className="row">
            <Link className="chip" href={`/week/?day=${next}`}>
              View next week
            </Link>
            <Link className="chip" href={`/todo/?plan=${next < today ? today : next}`}>
              Plan from {shortDay(next < today ? today : next)}
            </Link>
          </div>
        </>
      )}
    </details>
  );
}
