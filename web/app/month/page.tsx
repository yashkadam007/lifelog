"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Problem, Stepper, ViewTabs } from "@/components/Views";
import { useApi } from "@/lib/api";
import { lanes } from "@/lib/lanes";
import { addDays, addMonths, daysBetween, entryName, isDay, km, mondayOf, monthName, monthStart } from "@/lib/time";
import type { AppStatus, RangeView } from "@/lib/types";

export default function Month() {
  const asked = useSearchParams().get("day");
  const { data: status, error: offline } = useApi<AppStatus>("/status");
  const day = isDay(asked) ? asked : status?.today;
  const first = day && monthStart(day);
  const from = first && mondayOf(first);
  const to = first && addDays(mondayOf(addDays(addMonths(first, 1), -1)), 6);
  const { data: view, error } = useApi<RangeView>(from ? `/range?start=${from}&end=${to}` : null);
  if (!view || !day || !first || !from || !to) return <Problem text={error ?? offline} />;
  const weeks = Array.from({ length: (daysBetween(from, to) + 1) / 7 }, (_, i) => addDays(from, i * 7));
  const shown = view.entries.filter((e) => e.status !== "skipped");
  const count = shown.filter((e) => e.day.slice(0, 7) === first.slice(0, 7)).length;
  return <>
    <Problem text={error} />
    <header className="head"><div><span>{count} {count === 1 ? "entry" : "entries"}</span><h1>{monthName(first)}</h1></div>
      <div className="head-tools"><ViewTabs here="month" day={day} /><Stepper unit="month" day={day} /></div></header>
    <section className="panel month" aria-label="Month">
      <div className="month-names">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((n) => <span key={n}>{n}</span>)}</div>
      {weeks.map((week) => {
        const end = addDays(week, 6);
        const running = lanes(view.chapters.filter((c) => c.start_day <= end && (!c.end_day || c.end_day >= week)).map((c) => ({
          c, from: Math.max(0, daysBetween(week, c.start_day)), to: c.end_day ? Math.min(6, daysBetween(week, c.end_day)) : 6,
        })), (x) => x.from, (x) => x.to + 1);
        const height = Math.max(0, ...running.map((r) => r.lane + 1)) * 18;
        return <div className="month-week" key={week}>
          <div className="month-bars" style={{ height }}>{running.map(({ item: { c, from: a, to: b }, lane }) => <Link key={c.id} href={`/chapter/?id=${c.id}`} title={c.title}
            className={`span t-${c.type} ${c.parent_id ? "inner" : ""}`} style={{ top: lane * 18, left: `${(a / 7) * 100}%`, width: `calc(${((b - a + 1) / 7) * 100}% - 2px)` }}>{c.title}</Link>)}</div>
          {Array.from({ length: 7 }, (_, i) => addDays(week, i)).map((d) => {
            const list = shown.filter((e) => e.day === d);
            return <Link key={d} href={`/?day=${d}`} className={`month-day ${d.slice(0, 7) === first.slice(0, 7) ? "" : "outside"}`} aria-label={`${d}, ${list.length} entries`}>
              <b className={d === view.today ? "today" : ""}>{Number(d.slice(8))}</b><div style={{ height }} />
              {view.tasks.filter((t) => t.day === d).slice(0, 2).map((t) => <span key={t.id} className="mini todo">{t.title}</span>)}
              {list.slice(0, 3).map((e) => <span key={e.id} className={`mini c-${e.category} ${e.status}`}>{e.activity === "run" && e.distance_km ? <><i>Run </i>{km(e.distance_km)}</> : entryName(e)}</span>)}
              {list.length > 3 && <small>+{list.length - 3}<i> more</i></small>}
            </Link>;
          })}
        </div>;
      })}
    </section>
  </>;
}
