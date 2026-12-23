"use client";
import Link from "next/link";
import { Fragment, useState } from "react";
import { addDays, addMonths, dateRange, duration, entryName, km, mondayOf, shortDay } from "@/lib/time";
import type { Chapter, Entry } from "@/lib/types";
import { Icon } from "./Icon";

export function ViewTabs({ here, day }: { here: "day" | "week" | "month"; day: string }) {
  const tabs = [["day", `/?day=${day}`, "Day"], ["week", `/week/?day=${day}`, "Week"], ["month", `/month/?day=${day}`, "Month"]] as const;
  return <div className="tabs">{tabs.map(([key, href, name]) => <Link key={key} href={href} aria-current={here === key ? "page" : undefined}>{name}</Link>)}</div>;
}

export function Stepper({ unit, day }: { unit: "day" | "week" | "month"; day: string }) {
  const step = (n: number) => unit === "day" ? `/?day=${addDays(day, n)}` : unit === "week" ? `/week/?day=${addDays(mondayOf(day), 7 * n)}` : `/month/?day=${addMonths(day, n)}`;
  return <div className="stepper">
    <Link href={step(-1)} aria-label={`Previous ${unit}`}><Icon name="back" /></Link>
    <Link href={step(1)} aria-label={`Next ${unit}`}><Icon name="forward" /></Link>
  </div>;
}

export function PersonChip({ name, count }: { name: string; count?: number }) {
  return <Link className="person" href={`/person/?id=${encodeURIComponent(name)}`}><i>{[...name][0]}</i>{name}{count !== undefined && <small>{count}</small>}</Link>;
}

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function TripList({ chapters, title = "Trips" }: { chapters: Chapter[]; title?: string }) {
  if (!chapters.length) return null;
  return <section className="panel"><h2>{title}</h2>{chapters.map((c) => <Link className="line" key={c.id} href={`/chapter/?id=${c.id}`}><span>{c.title}</span><small>{dateRange(c.start_day, c.end_day)}</small></Link>)}</section>;
}

/** Labelled bars, longest first. */
export function Shares({ rows, show }: { rows: { key: string; name: string; value: number; href?: string }[]; show: (value: number) => string }) {
  const most = Math.max(1, ...rows.map((r) => r.value));
  return <>{rows.map((r) => <div className="share" key={r.key}>{r.href ? <Link href={r.href}>{r.name}</Link> : <span>{r.name}</span>}<b>{show(r.value)}</b><div className={`bar c-${r.key}`}><i style={{ width: `${(r.value / most) * 100}%` }} /></div></div>)}</>;
}

/** Entries as rows, newest first, under a heading for each year. */
export function EntryList({ entries, few = 30 }: { entries: Entry[]; few?: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? entries : entries.slice(0, few);
  return <div className="panel list entries">{shown.map((e, i) => <Fragment key={e.id}>
    {(i === 0 || shown[i - 1].day.slice(0, 4) !== e.day.slice(0, 4)) && <h2 className="eyebrow">{e.day.slice(0, 4)}</h2>}
    <Link href={`/entry/?id=${e.id}`}><small>{shortDay(e.day)}</small><div><strong><i className={`dot c-${e.category}`} />{entryName(e)}</strong><small>{[e.people.length && `with ${e.people.join(", ")}`, e.foods.join(", ")].filter(Boolean).join(" · ")}</small></div><span>{e.distance_km ? km(e.distance_km) : e.minutes ? duration(e.minutes) : ""}</span></Link>
  </Fragment>)}
  {entries.length > few && <button className="link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${entries.length - few} more`}</button>}</div>;
}

export function Problem({ text }: { text?: string }) {
  return text ? <p className="notice" role="alert">{text}</p> : null;
}

export function Stat({ value, label }: { value: React.ReactNode; label: string }) {
  return <div className="stat"><b>{value}</b><span>{label}</span></div>;
}
