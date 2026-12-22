"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChapterForm } from "@/components/ChapterForm";
import { Problem } from "@/components/Views";
import { useApi } from "@/lib/api";
import { dateRange, daysBetween, km, progress } from "@/lib/time";
import { CHAPTER_TYPES, type ChapterCard, type ChapterType } from "@/lib/types";

const FILTERS: [string, ChapterType[]][] = [["All", ["trip", "home", "project", "habit"]], ["Trips", ["trip"]], ["Home visits", ["home"]], ["Projects & habits", ["project", "habit"]]];

const facts = ({ chapter, summary, children }: ChapterCard) => [
  dateRange(chapter.start_day, chapter.end_day), chapter.people.length && `with ${chapter.people.join(", ")}`, `${summary.entries} ${summary.entries === 1 ? "entry" : "entries"}`,
  summary.run_km && `${km(summary.run_km)} run`, children.length && `${children.length} inside`,
].filter(Boolean).join(" · ");

export default function Chapters() {
  const router = useRouter();
  const [filter, setFilter] = useState(0);
  const [adding, setAdding] = useState(false);
  const { data, error } = useApi<{ today: string; chapters: ChapterCard[] }>("/chapters");
  if (!data) return <Problem text={error} />;
  const { today } = data;
  const shown = data.chapters.filter((c) => FILTERS[filter][1].includes(c.chapter.type) && !c.chapter.parent_id);
  const now = shown.filter((c) => c.chapter.start_day <= today && (!c.chapter.end_day || c.chapter.end_day >= today));
  const coming = shown.filter((c) => c.chapter.start_day > today).reverse();
  const past = shown.filter((c) => c.chapter.end_day && c.chapter.end_day < today);
  const years = [...new Set(past.map((c) => c.chapter.end_day!.slice(0, 4)))];
  return <>
    <Problem text={error} />
    <header className="head"><div><h1>Chapters</h1><p className="lead">A chapter is any stretch of days: a trip, a stay at home, a training plan. What you log during it is filed inside.</p></div>
      <div className="head-tools"><button className="primary" onClick={() => setAdding(true)}>New chapter</button></div></header>
    <div className="row">{FILTERS.map(([name], i) => <button key={name} className="chip" aria-pressed={filter === i} onClick={() => setFilter(i)}>{name}</button>)}</div>
    {!data.chapters.length && <section className="panel empty"><strong>No chapters yet</strong><p>Start with a trip you remember, or your current training plan. Rough dates are fine.</p></section>}
    {now.length > 0 && <section><h2 className="eyebrow">Happening now · {now.length}</h2><div className="cards">{now.map((card) => {
      const { chapter: c } = card, total = c.end_day ? daysBetween(c.start_day, c.end_day) + 1 : 0, note = progress(c, today);
      return <Link key={c.id} href={`/chapter/?id=${c.id}`} className={`inside t-${c.type}`}><small>{CHAPTER_TYPES[c.type]}</small><strong>{c.title}</strong><span>{facts(card)}</span>
        {total > 0 && <div className="bar"><i style={{ width: `${Math.min(100, ((daysBetween(c.start_day, today) + 1) / total) * 100)}%` }} /></div>}<span>{note[0].toUpperCase() + note.slice(1)}</span></Link>;
    })}</div></section>}
    {coming.length > 0 && <section><h2 className="eyebrow">Coming up · {coming.length}</h2>{coming.map((card) => { const n = daysBetween(today, card.chapter.start_day); return <Link key={card.chapter.id} href={`/chapter/?id=${card.chapter.id}`} className="panel coming"><strong>{card.chapter.title}</strong><small>{dateRange(card.chapter.start_day, card.chapter.end_day)} · starts in {n} {n === 1 ? "day" : "days"}</small></Link>; })}</section>}
    {years.map((year) => <section key={year}><h2 className="eyebrow">{year}</h2><div className="panel list">{past.filter((c) => c.chapter.end_day!.startsWith(year)).map((card) => {
      const { chapter: c } = card, from = Math.max(0, daysBetween(`${year}-01-01`, c.start_day)), to = daysBetween(`${year}-01-01`, c.end_day!) + 1;
      return <Link key={c.id} href={`/chapter/?id=${c.id}`}><div><strong>{c.title}</strong><small>{CHAPTER_TYPES[c.type]} · {facts(card)}</small></div><div className={`year-bar t-${c.type}`} aria-hidden="true"><i style={{ left: `${(from / 366) * 100}%`, width: `max(10px, ${((to - from) / 366) * 100}%)` }} /></div></Link>;
    })}</div></section>)}
    {past.length > 0 && <p className="hint">Each bar shows where the chapter sits in its year, January to December.</p>}
    {adding && <ChapterForm today={today} close={() => setAdding(false)} done={(id) => router.push(`/chapter/?id=${id}`)} />}
  </>;
}
