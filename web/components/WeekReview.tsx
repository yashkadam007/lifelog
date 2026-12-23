"use client";
import Link from "next/link";
import { useApi } from "@/lib/api";
import { addDays, entryName, fullDay, km, weekdayShort } from "@/lib/time";
import type { RangeView, TaskList } from "@/lib/types";
import { TickRow } from "./Tasks";
import { count, Mix, People, Problem } from "./Views";

export function WeekReview({ view }: { view: RangeView }) {
  const { data, error } = useApi<TaskList>("/tasks");
  const { summary, start, end, today } = view;
  const happened = view.entries.filter((e) => e.status === "happened"), pending = view.entries.filter((e) => e.status === "planned" && e.day <= today);
  const workouts = happened.filter((e) => !e.starred && (e.category === "exercise" || e.source === "fitlog"));
  const shown = [...happened.filter((e) => e.starred), ...workouts];
  const inWeek = (d: string | null | undefined) => !!d && d >= start && d <= end;
  const open = data?.open.filter((t) => inWeek(t.day) || inWeek(t.deadline)) ?? view.tasks, done = data?.done.filter((t) => inWeek(t.done_day)).length ?? 0;
  const next = addDays(end, 1), plan = next < today ? today : next;
  return <div className="review3">
    <section><h2>Where the week went</h2>{summary.logged_minutes ? <Mix minutes={summary.category_minutes} /> : <p className="dim">Nothing logged yet.</p>}</section>
    <section><h2>Highlights and workouts</h2><div className="mini">{shown.map((e) => <Link key={e.id} href={`/entry/?id=${e.id}`}><span>{e.starred && "★ "}{entryName(e)}</span><small>{e.distance_km ? km(e.distance_km) : weekdayShort(e.day)}</small></Link>)}</div>
      {!shown.length && <p className="dim">Highlight an entry to see it here.</p>}
      {summary.people.length > 0 && <div className="under"><People names={summary.people} /></div>}</section>
    <section><h2>To-dos this week{done > 0 && <small> {done} done</small>}</h2><Problem text={error} />
      {open.length ? <ul className="todo">{open.map((t) => <TickRow key={t.id} task={t} today={today} on={start} />)}</ul> : <p className="dim">None open.</p>}
      {pending.length > 0 && <p className="dim">{count(pending.length, "plan")} not confirmed: {pending.map((e, i) => <span key={e.id}>{i > 0 && ", "}<Link className="lk" href={`/?day=${e.day}`}>{e.title}</Link></span>)}</p>}
      <Link className="lk" href={`/todo/?plan=${plan}`}>Plan from {fullDay(plan, today)}</Link></section>
  </div>;
}
