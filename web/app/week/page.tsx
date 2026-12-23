"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Problem, Stat, Stepper, ViewTabs } from "@/components/Views";
import {WeekReview} from "@/components/WeekReview";
import { useApi } from "@/lib/api";
import { lanes } from "@/lib/lanes";
import { addDays, clockRange, dateRange, daysBetween, entryName, hourLabel, hoursText, isDay, km, mondayOf, weekdayDay } from "@/lib/time";
import type { AppStatus, Chapter, Entry, RangeView, Task } from "@/lib/types";

const HOUR = 22;

export default function Week() {
  const asked = useSearchParams().get("day");
  const { data: status, error: offline } = useApi<AppStatus>("/status");
  const day = isDay(asked) ? asked : status?.today;
  const start = day && mondayOf(day);
  const { data: view, error } = useApi<RangeView>(start ? `/range?start=${start}&end=${addDays(start, 6)}` : null);
  if (!view || !start || !day) return <Problem text={error ?? offline} />;
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const shown = view.entries.filter((e) => e.status !== "skipped");
  const timed = shown.filter((e) => e.start_min !== null);
  const from = timed.some((e) => e.start_min! < 360 || (e.end_min ?? 0) > 1440) ? 0 : 6;
  const pieces = timed.flatMap((entry) => {
    const column = daysBetween(start, entry.day), end = entry.end_min ?? entry.start_min! + 30;
    const first = { entry, column, start: entry.start_min!, end: Math.min(end, 1440) };
    return end > 1440 && column < 6 ? [first, { entry, column: column + 1, start: 0, end: end - 1440 }] : [first];
  });
  const span = (c: Chapter) => [Math.max(0, daysBetween(start, c.start_day)), Math.min(6, c.end_day ? daysBetween(start, c.end_day) : 6)];
  const strip = lanes([
    ...[...view.chapters].map((c) => ({ key: c.id, from: span(c)[0], to: span(c)[1], chapter: c, entry: null as Entry | null, task: null as Task | null })),
    ...shown.filter((e) => e.start_min === null).map((e) => ({ key: e.id, from: daysBetween(start, e.day), to: daysBetween(start, e.day), chapter: null as Chapter | null, entry: e as Entry | null, task: null as Task | null })),
    ...view.tasks.map((t) => ({ key: t.id, from: daysBetween(start, t.day!), to: daysBetween(start, t.day!), chapter: null as Chapter | null, entry: null as Entry | null, task: t as Task | null })),
  ], (x) => x.from, (x) => x.to + 1);
  return <>
    <Problem text={error} />
    <header className="head"><div><span>{start === mondayOf(view.today) ? "This week" : "Week of"}</span><h1>{dateRange(start, addDays(start, 6))}</h1></div>
      <div className="head-tools"><ViewTabs here="week" day={day} /><Stepper unit="week" day={day} /></div></header>
    <WeekReview view={view}/>
    <section className="panel week" aria-label="Week"><div className="week-inner">
      <div className="week-days">{days.map((d) => <Link key={d} href={`/?day=${d}`} aria-current={d === view.today ? "date" : undefined}>{weekdayDay(d)}</Link>)}</div>
      <div className="week-strip" style={{ height: Math.max(0, ...strip.map((s) => s.lane + 1)) * 24 }}>
        {strip.map(({ item, lane }) => item.task ? <Link key={item.key} href={`/?day=${item.task.day}`} className="span todo" title={`To do: ${item.task.title}`} style={{ top: lane * 24, left: `${(item.from / 7) * 100}%`, width: `calc(${100 / 7}% - 3px)` }}>{item.task.title}</Link> : <Link key={item.key} href={item.chapter ? `/chapter/?id=${item.chapter.id}` : `/entry/?id=${item.entry!.id}`}
          className={item.chapter ? `span t-${item.chapter.type} ${item.chapter.parent_id ? "inner" : ""}` : `span c-${item.entry!.category} ${item.entry!.status}`}
          style={{ top: lane * 24, left: `${(item.from / 7) * 100}%`, width: `calc(${((item.to - item.from + 1) / 7) * 100}% - 3px)` }}>
          {item.chapter ? item.chapter.title : `${entryName(item.entry!)}${item.entry!.distance_km ? ` · ${km(item.entry!.distance_km)}` : ""}`}</Link>)}
      </div>
      <div className="week-grid" style={{ height: (24 - from) * HOUR }}>
        {Array.from({ length: (24 - from) / 3 + 1 }, (_, i) => from + i * 3).map((h) => <div key={h} className="hour" style={{ top: (h - from) * HOUR }}><span>{hourLabel(h)}</span></div>)}
        <div className="week-columns">{days.map((d, column) => <div key={d} className="week-column" style={{ left: `${(column / 7) * 100}%` }}>
          {lanes(pieces.filter((p) => p.column === column), (p) => p.start, (p) => Math.max(p.end, p.start + 45)).map(({ item: p, lane, of }) =>
            <Link key={p.entry.id} href={`/entry/?id=${p.entry.id}`} title={`${entryName(p.entry)}, ${clockRange(p.entry.start_min!, p.entry.end_min)}`} className={`block c-${p.entry.category} ${p.entry.status}`}
              style={{ top: (p.start / 60 - from) * HOUR, height: Math.max(((p.end - p.start) / 60) * HOUR - 1, 16), left: `${(lane / of) * 100}%`, width: `${100 / of}%` }}><strong>{entryName(p.entry)}</strong></Link>)}
        </div>)}</div>
      </div>
    </div></section>
    <div className="stats"><Stat value={view.summary.entries} label="entries" /><Stat value={view.summary.logged_days} label="days logged" /><Stat value={hoursText(view.summary.logged_minutes)} label="logged" /><Stat value={view.chapters.length} label={view.chapters.length === 1 ? "chapter" : "chapters"} /></div>
  </>;
}
