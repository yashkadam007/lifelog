"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useShell } from "@/components/Shell";
import { Head, Kind, Problem, Rail, ViewTabs, weekStep } from "@/components/Views";
import { WeekReview } from "@/components/WeekReview";
import { useApi } from "@/lib/api";
import { addDays, clock, clockRange, daysBetween, daysFrom, entryName, hourLabel, hoursText, isDay, mondayOf, span, weekdayShort } from "@/lib/time";
import type { RangeView } from "@/lib/types";

const HOUR = 36, LEAST = 22; // pixels
interface Event { key: string; href: string; column: number; start: number; end: number; title: string; category: string; status: string; when: string }
interface Placed { event: Event; left: number; width: number; top: number; height: number }

/** Things that start close together share the width. One that starts later sits over the longer one, stepped in. */
function place(events: Event[], from: number): Placed[] {
  const clusters: { end: number; steps: { event: Event; top: number; height: number }[][] }[] = [];
  for (const event of [...events].sort((a, b) => a.start - b.start || b.end - a.end)) {
    const top = (event.start / 60 - from) * HOUR, height = Math.max((Math.min(event.end, 1440) / 60 - from) * HOUR - top - 2, LEAST), last = clusters.at(-1);
    if (last && top < last.end) {
      last.end = Math.max(last.end, top + height);
      const step = last.steps.at(-1)!;
      if (top - step[0].top < 38) step.push({ event, top, height }); else last.steps.push([{ event, top, height }]);
    } else clusters.push({ end: top + height, steps: [[{ event, top, height }]] });
  }
  return clusters.flatMap((c) => c.steps.flatMap((step, k) => { const inset = Math.min(k * 14, 56), width = (100 - inset) / step.length; return step.map((p, j) => ({ ...p, left: inset + j * width, width })); }));
}

export default function Week() {
  const asked = useSearchParams().get("day"), { status } = useShell();
  const day = isDay(asked) ? asked : status?.today, start = day && mondayOf(day);
  const { data: view, error } = useApi<RangeView>(start ? `/range?start=${start}&end=${addDays(start, 6)}` : null);
  if (!view || !start || !day) return <Problem text={error} />;
  const days = daysFrom(start, 7), shown = view.entries.filter((e) => e.status !== "skipped"), { today } = view;
  const timed: Event[] = [
    ...shown.filter((e) => e.start_min !== null).map((e) => ({ key: e.id, href: `/entry/?id=${e.id}`, column: daysBetween(start, e.day), start: e.start_min!, end: e.end_min ?? (e.status === "ongoing" && e.day === today && status ? Math.max(status.now_min, e.start_min! + 30) : e.start_min! + 30), title: entryName(e), category: e.category, status: e.status, when: clockRange(e.start_min!, e.end_min) })),
    ...view.tasks.filter((t) => t.day && t.planned_min !== null).map((t) => ({ key: t.id, href: `/todo/?open=${t.id}`, column: daysBetween(start, t.day!), start: t.planned_min!, end: t.planned_min! + t.estimate_min!, title: t.title, category: t.category ?? "other", status: "planned", when: `to-do, ${clock(t.planned_min!)}` })),
  ];
  const loose = [
    ...shown.filter((e) => e.start_min === null).map((e) => ({ key: e.id, href: `/entry/?id=${e.id}`, day: e.day, title: entryName(e), category: e.category, status: e.status })),
    ...view.tasks.filter((t) => t.day && t.planned_min === null).map((t) => ({ key: t.id, href: `/todo/?open=${t.id}`, day: t.day!, title: t.title, category: t.category ?? "other", status: "planned" })),
  ];
  // The day starts at 6 unless something was logged before that. What ran past midnight carries on in the next column.
  const from = Math.min(6, ...timed.map((e) => Math.floor(e.start / 180) * 3));
  const events = timed.flatMap((e) => e.end > 1440 && e.column < 6 && e.end - 1440 > from * 60 ? [e, { ...e, key: `${e.key}+`, column: e.column + 1, start: from * 60, end: e.end - 1440 }] : [e]);
  const now = days.indexOf(today);
  return <>
    <Problem text={error} />
    <Head title={span(start, addDays(start, 6), today)} lead={`${view.summary.logged_days} of 7 days logged${view.summary.logged_minutes ? `, ${hoursText(view.summary.logged_minutes)} in all` : ""}.`}><ViewTabs here="week" day={day} /></Head>
    <Rail from={start} days={7} view={view} today={today} step={weekStep("/week/", day)} />
    {loose.length > 0 && <div className="loose">{days.map((d) => <div key={d}>{loose.filter((x) => x.day === d).map((x) => <Link key={x.key} href={x.href} title={x.title} className={`c-${x.category} ${x.status}`}>{x.title}</Link>)}</div>)}</div>}
    <section className="wk" aria-label="Week" style={{ height: (24 - from) * HOUR }}>
      {Array.from({ length: (24 - from) / 3 + 1 }, (_, i) => from + i * 3).map((h) => <div key={h} className="h" style={{ top: (h - from) * HOUR }}><span>{hourLabel(h)}</span></div>)}
      {days.map((d, column) => <div key={d} className="cell" style={{ left: `${(column / 7) * 100}%` }}>{place(events.filter((e) => e.column === column), from).map(({ event: e, left, width, top, height }) =>
        <Link key={e.key} href={e.href} title={`${e.title}, ${e.when}`} className={`ev c-${e.category} ${e.status}`} style={{ top, height, left: `calc(${left}% + 2px)`, width: `calc(${width}% - 4px)` }}><strong>{e.title}</strong>{height > 38 && clock(e.start)}</Link>)}</div>)}
      {now >= 0 && status && status.now_min >= from * 60 && <div className="line-now" style={{ top: (status.now_min / 60 - from) * HOUR, left: `${(now / 7) * 100}%` }} />}
    </section>
    <div className="agenda">{days.map((d) => {
      const list = [...loose.filter((x) => x.day === d).map((x) => ({ ...x, start: null })), ...timed.filter((e) => days[e.column] === d).sort((a, b) => a.start - b.start)];
      return <section key={d}><Link href={`/?day=${d}`}><small>{weekdayShort(d)}</small><b>{Number(d.slice(8))}</b></Link><ul>{list.map((x) => <li key={x.key}><Link href={x.href}><Kind of={x.category} className={x.status} /><span>{x.title}</span><small>{x.start === null ? "" : clock(x.start)}</small></Link></li>)}
        {!list.length && <li><small>{d > today ? "Open" : "Nothing logged"}</small></li>}</ul></section>;
    })}</div>
    <WeekReview view={view} />
  </>;
}
