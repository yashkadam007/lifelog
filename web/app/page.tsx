"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@/components/Icon";
import { Ongoing } from "@/components/Ongoing";
import { Unconfirmed, WorkoutMatches } from "@/components/Review";
import { useShell } from "@/components/Shell";
import { Confirm, Spine } from "@/components/Spine";
import { DayTasks } from "@/components/Tasks";
import { count, Head, Kind, Mix, Note, People, PickDate, Problem, Rail, ViewTabs, weekStep } from "@/components/Views";
import { api, useApi } from "@/lib/api";
import { usePhone } from "@/lib/phone";
import { useSwipe } from "@/lib/swipe";
import { addDays, awayText, dayName, daysBetween, duration, entryName, fullDay, hoursText, isDay, km, mondayOf, progress } from "@/lib/time";
import type { DayView, RangeView } from "@/lib/types";

export default function Today() {
  const asked = useSearchParams().get("day"), chosen = isDay(asked) ? asked : null;
  const { log, status } = useShell(), phone = usePhone(), router = useRouter();
  const { data: view, error } = useApi<DayView>(chosen ? `/day?day=${chosen}` : "/day");
  const at = chosen ?? view?.day, from = at && addDays(mondayOf(at), phone ? 0 : -7), days = phone ? 7 : 14;
  const { data: range } = useApi<RangeView>(from ? `/range?start=${from}&end=${addDays(from, days - 1)}` : null);
  const move = (n: number) => { if (view) router.push(`/?day=${addDays(view.day, n)}`, { scroll: false }); };
  const swipe = useSwipe(() => move(1), () => move(-1));
  if (!view || !from) return <Problem text={error} />;
  const { day, today, summary } = view, day_ = day === today ? undefined : day;
  const untimed = view.entries.filter((e) => e.start_min === null && e.status !== "skipped"), skipped = view.entries.filter((e) => e.status === "skipped");
  const trip = view.chapters.filter((c) => c.type === "trip" || c.type === "home").sort((a, b) => Number(!!a.parent_id) - Number(!!b.parent_id))[0];
  const away = Math.abs(daysBetween(day, today)) < 2 ? dayName(day, today) : awayText(day, today), asking = view.entries.filter((e) => e.status === "planned" && day <= today && (day < today || (e.start_min ?? 0) <= view.now_min)).length;
  const lead = `${away.charAt(0).toUpperCase()}${away.slice(1)}. ${trip ? `${progress(trip, day).replace(/^./, (c) => c.toUpperCase())}, ${trip.title}. ` : ""}${asking ? `${count(asking, "plan")} to confirm.` : ""}`;
  const waking = status ? status.preferences.waking_end - status.preferences.waking_start : 960;
  const empty = !untimed.length && !view.carried.length && !view.entries.some((e) => e.status !== "skipped") && !view.tasks.some((t) => t.day === day && t.planned_min !== null);
  return <div className="day-page" {...swipe}>
    <Problem text={error} />
    <Head title={fullDay(day, today)} lead={lead}>{day_ && <Link className="btn" href="/">Today</Link>}<PickDate value={day} change={(d) => router.push(`/?day=${d}`)} /><ViewTabs here="day" day={day} /></Head>
    <Rail from={from} days={days} view={range} selected={day} today={today} step={weekStep("/", day)} />
    <button className="ask" onClick={() => log({ day: day_ })}><Icon name="plus" size={20} /><span>Log anything: “gym 6 to 8”, “lunch with Sam yesterday”</span><kbd>⌘K</kbd></button>
    {view.ongoing.filter((e) => e.day !== day).map((e) => <Ongoing key={e.id} entry={e} view={view} />)}
    <Unconfirmed view={view} />
    <WorkoutMatches view={view} />
    <div className="cols">
      <div>
        {untimed.map((e) => <div className="any" key={e.id}><Kind of={e.category} className={e.status} /><Link href={`/entry/?id=${e.id}`}><strong>{e.starred && "★ "}{entryName(e)}</strong>{e.people.length > 0 && <small>with {e.people.join(" and ")}</small>}</Link>
          {e.status === "planned" && day <= today ? <Confirm entry={e} /> : <small>{[e.distance_km && km(e.distance_km), e.minutes && duration(e.minutes), e.part_of_day ?? "any time"].filter(Boolean).join(", ")}</small>}</div>)}
        <Spine view={view} />
        {empty && <div className="blank"><strong>{day > today ? "Nothing planned" : "Nothing logged"}</strong>{day > today ? "Plans for this day will show here." : "Add what you remember. Rough times are fine."}<br /><button className="btn" onClick={() => log({ day: day_ })}>{day > today ? "Plan something" : "Log something"}</button></div>}
        {skipped.length > 0 && <p className="dim skipped">Skipped: {skipped.map((e, i) => <span key={e.id}>{i > 0 && ", "}<Link href={`/entry/?id=${e.id}`}>{e.title}</Link></span>)}</p>}
        {phone && <DayTasks view={view} />}
        {day <= today && <div className="note"><Note key={day} label="Day note" value={view.note} placeholder="A line about the day" save={(note) => api(`/journal/${day}`, "PATCH", { note })}><h2>Anything worth remembering?</h2></Note></div>}
      </div>
      <aside>
        {!phone && <DayTasks view={view} />}
        {summary.logged_minutes > 0 && <section><h2>{hoursText(summary.logged_minutes)} accounted for</h2><Mix minutes={summary.category_minutes} whole={waking} /><small className="under">The bar is your {hoursText(waking).replace(" h", "")} waking hours.</small></section>}
        {summary.people.length > 0 && <section><h2>With</h2><People names={summary.people.map(([name]) => name)} /></section>}
        {view.on_this_day.length > 0 && <section><h2>On this day</h2><div className="mini">{view.on_this_day.map((e) => <Link key={e.id} href={`/entry/?id=${e.id}`}><span>{entryName(e)}</span><small>{e.day.slice(0, 4)}</small></Link>)}</div></section>}
      </aside>
    </div>
  </div>;
}
