"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useShell } from "@/components/Shell";
import { Avatar, count, Head, Kind, Problem } from "@/components/Views";
import { useApi } from "@/lib/api";
import { dayMonthYear, daysFrom, daysInMonth, hoursText, periodName, shortDay, span } from "@/lib/time";
import type { YearView } from "@/lib/types";

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
const mix = (colour: string, part: number) => `color-mix(in srgb, var(${colour}) ${part}%, var(--page))`;
const total = (spent: Record<string, number>, only: string | null) => only ? spent[only] ?? 0 : Object.values(spent).reduce((a, b) => a + b, 0);

function Heat({ data, year, only, today }: { data: YearView; year: number; only: string | null; today: string }) {
  const { kind } = useShell();
  const trips = data.chapters.filter((c) => !c.parent_id && (c.type === "trip" || c.type === "home"));
  const away = (d: string) => trips.some((c) => c.start_day <= d && (c.end_day ?? today) >= d);
  return <div className={`heat ${only ? `c-${only}` : ""}`}>{MONTHS.map((m) => {
    const month = `${year}-${m}`;
    return <div className="mo" key={m}><span>{periodName(month).slice(0, 3)}</span><div>{daysFrom(`${month}-01`, daysInMonth(month)).map((d) => {
      if (d > today) return <i key={d} className={`next ${away(d) ? "away" : ""}`} />;
      const spent = data.days[d], minutes = total(spent ?? {}, only), trip = !only && away(d);
      const fill = trip ? "var(--teal)" : only ? minutes ? mix("--bar", minutes < 45 ? 45 : minutes < 80 ? 70 : 100) : "" : spent ? mix("--ink", minutes < 60 ? 20 : minutes < 150 ? 38 : 62) : "";
      const label = `${shortDay(d)}, ${minutes ? hoursText(minutes) : spent && !only ? "logged" : "nothing"}${only ? ` of ${kind(only)}` : ""}${trip ? ", on a trip" : ""}`;
      return <Link key={d} href={`/?day=${d}`} title={label} aria-label={label} style={fill ? { background: fill } : undefined} />;
    })}</div><em>{trips.filter((c) => c.start_day.startsWith(month)).map((c, i) => <span key={c.id}>{i > 0 && ", "}<Link href={`/chapter/?id=${c.id}`}>{c.title}</Link></span>)}</em></div>;
  })}</div>;
}

/** Everything so far: a row for each year, a square for each month. */
function Years({ data, only, today }: { data: YearView; only: string | null; today: string }) {
  const months: Record<string, number> = {};
  for (const [day, spent] of Object.entries(data.days)) months[day.slice(0, 7)] = (months[day.slice(0, 7)] ?? 0) + total(spent, only);
  const most = Math.max(1, ...Object.values(months));
  return <div className={`heat all ${only ? `c-${only}` : ""}`}>{[...data.years].reverse().map((y) => <div className="mo" key={y}><Link href={`/year/?year=${y}`}>{y}</Link><div>{MONTHS.map((m) => {
    const key = `${y}-${m}`, spent = months[key] ?? 0, label = `${periodName(key)} ${y}, ${spent ? hoursText(spent) : "nothing"}`;
    return key > today.slice(0, 7) ? <i key={m} className="next" /> : <Link key={m} href={`/month/?day=${key}-01`} title={label} aria-label={label} style={key in months && (spent || !only) ? { background: mix(only ? "--bar" : "--ink", 15 + (spent / most) * (only ? 85 : 60)) } : undefined} />;
  })}</div><em>{hoursText(MONTHS.reduce((n, m) => n + (months[`${y}-${m}`] ?? 0), 0))}</em></div>)}</div>;
}

export default function Year() {
  const asked = useSearchParams().get("year"), { kind, status } = useShell();
  const [picked, setPicked] = useState<string | null>(null);
  const year = asked === "all" ? null : asked && /^\d{4}$/.test(asked) ? Number(asked) : status && Number(status.today.slice(0, 4));
  const { data, error } = useApi<YearView>(year === undefined ? null : year === null ? "/year" : `/year?year=${year}`);
  if (!data || !status) return <Problem text={error} />;
  const { summary } = data, { today } = status, only = picked && picked in summary.category_minutes ? picked : null;
  const slots = data.year !== null ? MONTHS.map((m) => `${data.year}-${m}`) : data.years.map(String);
  const by = (key: string) => slots.map((slot) => Object.entries(data.days).reduce((n, [day, spent]) => day.startsWith(slot) ? n + (spent[key] ?? 0) : n, 0));
  const cats = Object.entries(summary.category_minutes).map(([key, minutes]) => ({ key, minutes, bars: by(key) })), most = Math.max(1, ...cats.flatMap((c) => c.bars));
  const share = data.waking_share >= .1 ? Math.round(data.waking_share * 100) : Math.round(data.waking_share * 1000) / 10;
  return <>
    <Problem text={error} />
    <Head title={data.year ?? "All time"} lead={data.year ? span(data.start, data.end, today) : `Since ${dayMonthYear(data.start)}`}><div className="seg">{[...data.years].reverse().slice(0, 4).map((y) => <Link key={y} href={`/year/?year=${y}`} aria-current={data.year === y ? "page" : undefined}>{y}</Link>)}<Link href="/year/?year=all" aria-current={data.year === null ? "page" : undefined}>All time</Link></div></Head>
    <div className="facts"><div><b>{summary.logged_days.toLocaleString("en-GB")}</b>{summary.logged_days === 1 ? "day" : "days"} logged</div><div><b>{hoursText(summary.logged_minutes)}</b>accounted for</div><div><b>{data.days_away}</b>days on {count(summary.trips, "trip")}</div><div><b>{data.new_places}</b>new {data.new_places === 1 ? "place" : "places"}</div></div>
    <h2>{only ? `${data.year ? "Days" : "Months"} with ${kind(only)}` : data.year ? "Every day" : "Every month"}</h2>
    {data.year !== null ? <Heat data={data} year={data.year} only={only} today={today} /> : <Years data={data} only={only} today={today} />}
    <div className={`lg ${only ? `c-${only}` : ""}`}>{only ? <button className="lk" onClick={() => setPicked(null)}>Show everything</button> : <><i /><span>nothing</span>{[20, 38, 62].map((n) => <i key={n} style={{ background: mix("--ink", n) }} />)}<span>more hours</span>{data.year !== null && <><i style={{ background: "var(--teal)" }} /><span>on a trip or at home</span></>}</>}</div>
    <div className="two"><section><h2>Where the time went</h2><small>Pick one to see it on the {data.year ? "days" : "months"} above.</small>
      <div className="cats">{cats.map(({ key, minutes, bars }) => <button key={key} className={`cat c-${key}`} aria-pressed={only === key} onClick={() => setPicked(only === key ? null : key)}><Kind of={key} /><span>{kind(key)}</span><span className="sp" aria-hidden="true">{bars.map((n, i) => <i key={i} style={{ height: `${(n / most) * 100}%` }} />)}</span><b>{hoursText(minutes)}</b></button>)}</div>
      <p className="dim">Timed entries cover {share}% of your waking hours. What you didn’t log is left out.{status.fitlog_url && <> Running history is in <a className="text" href={status.fitlog_url}>Fitlog</a>.</>}</p></section>
      <section><h2>Most time with</h2>{data.people.slice(0, 8).map((p) => <Link key={p.name} className="pl" href={`/person/?id=${encodeURIComponent(p.name)}`}><Avatar name={p.name} /><div>{p.name}<small>{[p.minutes ? `${hoursText(p.minutes)} together` : p.times > 0 && count(p.times, "time"), p.trip_days > 0 && count(p.trip_days, "trip day")].filter(Boolean).join(", ")}</small></div></Link>)}
        {!data.people.length && <p className="dim">Nobody yet. Say who you were with, like “dinner with Sam”.</p>}</section></div>
  </>;
}
