"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChapterForm } from "@/components/ChapterForm";
import { Choice, Head, Problem } from "@/components/Views";
import { useApi } from "@/lib/api";
import { awayText, daysBetween, daysInMonth, progress, span } from "@/lib/time";
import { CHAPTER_TYPES, type Chapter, type ChapterCard, type ChapterType } from "@/lib/types";

const FILTERS: Record<string, ChapterType[]> = { all: ["trip", "home", "project", "habit"], trips: ["trip"], home: ["home"], habits: ["project", "habit"] };
/** How far through its year a day is, along twelve equal months. */
const along = (day: string) => { const [, month, date] = day.split("-").map(Number); return ((month - 1 + (date - 1) / daysInMonth(day.slice(0, 7))) / 12) * 100; };

export default function Chapters() {
  const router = useRouter();
  const [filter, setFilter] = useState("all");
  const [adding, setAdding] = useState(false);
  const { data, error } = useApi<{ today: string; chapters: ChapterCard[] }>("/chapters");
  if (!data) return <Problem text={error} />;
  const { today } = data, shown = data.chapters.map((c) => c.chapter).filter((c) => FILTERS[filter].includes(c.type) && !c.parent_id);
  const now = shown.filter((c) => c.start_day <= today && (!c.end_day || c.end_day >= today)), ahead = shown.filter((c) => c.start_day > today).reverse(), past = shown.filter((c) => c.end_day && c.end_day < today);
  const years = [...new Set(past.map((c) => c.start_day.slice(0, 4)))].sort().reverse();
  const about = (c: Chapter) => `${span(c.start_day, c.end_day, today)}${c.people.length ? `, with ${c.people.join(" and ")}` : ""}`;
  return <>
    <Problem text={error} />
    <Head title="Chapters" lead="A chapter is a stretch of days, like a trip, a stay at home or a training plan. What you log in those days is filed inside."><button className="btn solid" onClick={() => setAdding(true)}>New chapter</button></Head>
    <Choice label="Show" className="keep" value={filter} change={setFilter} options={[["all", "All"], ["trips", "Trips"], ["home", "Home visits"], ["habits", "Projects, habits"]]} />
    {now.length > 0 && <section><h2>Now</h2><div className="nowc">{now.map((c) => {
      const length = c.end_day ? daysBetween(c.start_day, c.end_day) + 1 : 0, gone = daysBetween(c.start_day, today) + 1, week = length > 21 ? 7 : 1, parts = Math.ceil(length / week);
      return <Link key={c.id} className={`t-${c.type}`} href={`/chapter/?id=${c.id}`}><small>{CHAPTER_TYPES[c.type]}, {progress(c, today)}</small><strong>{c.title}</strong><small>{about(c)}</small>
        {parts > 60 ? <span className="prog whole"><i style={{ width: `${(gone / length) * 100}%` }} /></span> : parts > 0 && <span className="prog">{Array.from({ length: parts }, (_, i) => <i key={i} className={i < Math.ceil(gone / week) ? "on" : ""} />)}</span>}</Link>;
    })}</div></section>}
    {ahead.length > 0 && <section><h2>Ahead</h2><div className="mini">{ahead.map((c) => <Link key={c.id} href={`/chapter/?id=${c.id}`}><span>{c.title} <small>{about(c)}</small></span><small>{awayText(c.start_day, today)}</small></Link>)}</div></section>}
    {years.map((year) => <section key={year}><div className="ax hd"><h2>{year}</h2><span className="mm" aria-hidden="true">{[..."JFMAMJJASOND"].map((m, i) => <span key={i}>{m}</span>)}</span></div>{past.filter((c) => c.start_day.startsWith(year)).map((c) => {
      const from = along(c.start_day), to = c.end_day!.startsWith(year) ? along(c.end_day!) + .3 : 100;
      return <Link key={c.id} className={`ax t-${c.type}`} href={`/chapter/?id=${c.id}`}><span><strong>{c.title}</strong><small>{CHAPTER_TYPES[c.type]}, {span(c.start_day, c.end_day, `${year}-01-01`)}</small></span><span className="tr" aria-hidden="true"><i style={{ left: `${from}%`, width: `${Math.max(0, to - from)}%` }} /></span></Link>;
    })}</section>)}
    {!shown.length && <p className="dim">{data.chapters.length ? "None yet." : "No chapters yet. Start with a trip you remember, or your current training plan. Rough dates are fine."}</p>}
    {adding && <ChapterForm today={today} close={() => setAdding(false)} done={(id) => router.push(`/chapter/?id=${id}`)} />}
  </>;
}
