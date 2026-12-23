"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/Icon";
import { useShell } from "@/components/Shell";
import { Bands, bands, count, Head, Problem, ViewTabs } from "@/components/Views";
import { useApi } from "@/lib/api";
import { addDays, addMonths, daysBetween, daysFrom, isDay, km, mondayOf, monthName, monthStart } from "@/lib/time";
import type { RangeView } from "@/lib/types";

export default function Month() {
  const asked = useSearchParams().get("day"), { status } = useShell();
  const day = isDay(asked) ? asked : status?.today, first = day && monthStart(day);
  const from = first && mondayOf(first), to = first && addDays(mondayOf(addDays(addMonths(first, 1), -1)), 6);
  const { data: view, error } = useApi<RangeView>(from ? `/range?start=${from}&end=${to}` : null);
  if (!view || !day || !first || !from || !to) return <Problem text={error} />;
  const weeks = Array.from({ length: (daysBetween(from, to) + 1) / 7 }, (_, i) => addDays(from, i * 7)), month = first.slice(0, 7), next = addMonths(first, 1);
  const shown = view.entries.filter((e) => e.status !== "skipped"), done = shown.filter((e) => e.status === "happened" && e.day.startsWith(month)).length;
  const trips = view.chapters.filter((c) => !c.parent_id && (c.type === "trip" || c.type === "home"));
  const along = view.chapters.filter((c) => (c.type === "project" || c.type === "habit") && c.start_day < next && (!c.end_day || c.end_day >= first));
  return <>
    <Problem text={error} />
    <Head title={monthName(first)} lead={<>{count(done, "entry", "entries")}.{along.length > 0 && <> Running all along: {along.map((c, i) => <span key={c.id}>{i > 0 && ", "}<Link className="text" href={`/chapter/?id=${c.id}`}>{c.title}</Link></span>)}.</>}</>}>
      <Link className="btn" href={`/month/?day=${addMonths(day, -1)}`} aria-label="Previous month"><Icon name="back" size={16} /></Link><Link className="btn" href={`/month/?day=${next}`} aria-label="Next month"><Icon name="forward" size={16} /></Link><ViewTabs here="month" day={day} /></Head>
    <section className="cal" aria-label="Month">
      <div className="names">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((n) => <span key={n}>{n}</span>)}</div>
      {weeks.map((week) => {
        const lines = Math.max(0, ...bands(trips, week, 7).map((b) => b.row + 1));
        return <div className="wkrow" key={week}>
          {daysFrom(week, 7).map((d) => {
            const list = [...shown.filter((e) => e.day === d).map((e) => ({ id: e.id, category: e.category, status: e.status as string, title: e.activity === "run" && e.distance_km ? `Run ${km(e.distance_km)}` : e.title })),
              ...view.tasks.filter((t) => t.day === d).map((t) => ({ id: t.id, category: t.category ?? "other", status: "planned", title: t.title }))];
            const spent = Object.entries(view.days[d] ?? {});
            return <Link key={d} href={`/?day=${d}`} className={`dy ${d === view.today ? "today" : ""} ${d.startsWith(month) ? "" : "outside"}`} aria-label={`${d}, ${count(list.length, "item")}`}>
              <b>{Number(d.slice(8))}</b>{lines > 0 && <span className="room" style={{ height: lines * 25 }} />}
              {list.slice(0, 3).map((x) => <span key={x.id} className={`ln c-${x.category} ${x.status}`}><i /><span>{x.title}</span></span>)}{list.length > 3 && <small>{list.length - 3} more</small>}
              <span className="fill">{spent.length ? spent.map(([key, m]) => <i key={key} className={`c-${key}`} style={{ width: `${Math.min(100, (m / 300) * 100)}%` }} />) : list.length > 0 && <i className="some" />}</span></Link>;
          })}
          <Bands chapters={trips} from={week} days={7} top={34} height={25} />
        </div>;
      })}
    </section>
  </>;
}
