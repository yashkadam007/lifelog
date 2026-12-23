"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ChapterForm } from "@/components/ChapterForm";
import { useShell } from "@/components/Shell";
import { Bands, bands, count, Crumb, EntryRows, Head, Kind, Menu, Mix, People, Problem } from "@/components/Views";
import { announceChange, api, useApi } from "@/lib/api";
import { addDays, awayText, dayMonth, daysBetween, daysFrom, entryName, hoursText, mondayOf, progress, span, weekdayShort } from "@/lib/time";
import { CHAPTER_TYPES, type Chapter, type ChapterDetail, type Entry } from "@/lib/types";

const WIDE = 9; // days that fit side by side
const LONG = 21; // beyond this, only days with something in them

function Itinerary({ chapter, entries, stops, today }: { chapter: Chapter; entries: Entry[]; stops: Chapter[]; today: string }) {
  const { log } = useShell(), [all, setAll] = useState(false);
  const last = chapter.end_day ?? today, length = Math.max(1, daysBetween(chapter.start_day, last) + 1), wide = length <= WIDE;
  const has = new Set(entries.map((e) => e.day)), every = [...new Set([...entries.map((e) => e.day), ...(length <= LONG ? daysFrom(chapter.start_day, length) : [])])].sort();
  const days = length <= LONG ? every : [...every].reverse(), shown = all ? days : days.slice(0, LONG);
  const mark = (d: string) => stops.filter((s) => s.start_day === d);
  // In a longer list, empty days in a row take one line.
  const quiet = (d?: string) => !!d && !wide && d < today && !has.has(d), rows: [string, string][] = [];
  for (const d of shown) { const row = rows.at(-1); if (row && quiet(d) && quiet(row[1]) && !mark(d).length) row[1] = d; else rows.push([d, d]); }
  if (!entries.length && last < today) return <p className="dim">Nothing logged on these days. <button className="lk" onClick={() => log({ day: chapter.start_day })}>Add something you remember</button></p>;
  return <>{wide && stops.length > 0 && <div className="stopline" style={{ height: Math.max(...bands(stops, chapter.start_day, length).map((b) => b.row + 1)) * 28 }}><Bands chapters={stops} from={chapter.start_day} days={length} height={28} /></div>}
    <div className={`itin ${wide ? "wide" : ""}`} style={wide ? { gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` } : undefined}>{rows.map(([d, until]) => <section key={d} className={d === today ? "is" : ""}>
      {mark(d).map((s) => <Link key={s.id} className="stoph" href={`/chapter/?id=${s.id}`}>{s.title}, {span(s.start_day, s.end_day, today)}</Link>)}
      <h2><Link href={`/?day=${d}`}>{length > LONG ? dayMonth(d) : Number(d.slice(8))} <small>{weekdayShort(d)}</small></Link></h2>
      <ul>{entries.filter((e) => e.day === d).map((e) => <li key={e.id}><Link href={`/entry/?id=${e.id}`}><Kind of={e.category} size={13} className={e.status} /><span>{entryName(e)}</span></Link></li>)}{!has.has(d) && <li><small>{d > today ? "Open" : until === d ? "Nothing logged" : `Nothing logged through ${dayMonth(until)}`}</small></li>}</ul></section>)}</div>
    {days.length > shown.length && <button className="lk" onClick={() => setAll(true)}>Show all {days.length} days</button>}</>;
}

/** A column for each week, Monday at the top. */
function Weeks({ chapter, entries, today }: { chapter: Chapter; entries: Entry[]; today: string }) {
  const first = mondayOf(chapter.start_day), end = chapter.end_day ?? today, weeks = Math.ceil((daysBetween(first, end) + 1) / 7), every = weeks > 30 ? 8 : weeks > 16 ? 4 : 2;
  return <div className="weeks"><div className={`wkgrid c-${chapter.rule_category ?? entries[0]?.category ?? "other"}`}>{Array.from({ length: weeks }, (_, w) => [...daysFrom(addDays(first, w * 7), 7).map((d) => {
    const entry = entries.find((e) => e.day === d && e.status === "happened"), label = `${dayMonth(d)}, ${entry ? entryName(entry) : "none"}`;
    return d < chapter.start_day || d > end || d > today ? <i key={d} /> : <Link key={d} className={entry ? "on" : ""} href={entry ? `/entry/?id=${entry.id}` : `/?day=${d}`} title={label} aria-label={label} />;
  }), <small key={w}>{w % every ? "" : dayMonth(addDays(first, w * 7))}</small>])}</div></div>;
}

export default function ChapterPage() {
  const id = useSearchParams().get("id"), router = useRouter(), { toast, kind } = useShell();
  const [form, setForm] = useState<"edit" | "inside" | null>(null);
  const { data, error } = useApi<ChapterDetail>(id ? `/chapters/${encodeURIComponent(id)}` : null);
  if (!data) return <Problem text={error ?? (id ? undefined : "That chapter doesn't exist.")} />;
  const { chapter: c, summary, today } = data, trip = c.type === "trip" || c.type === "home", dates = span(c.start_day, c.end_day, today);
  const running = c.start_day <= today && (!c.end_day || c.end_day >= today), length = daysBetween(c.start_day, c.end_day ?? today) + 1;
  const state = running ? progress(c, today) : c.start_day > today ? awayText(c.start_day, today) : `finished ${awayText(c.end_day!, today)}`;
  const people = [...new Set([...c.people, ...summary.people.map(([name]) => name)])], counts = new Map(summary.people), done = data.entries.filter((e) => e.status === "happened"), days = new Set(done.map((e) => e.day)).size;
  const remove = async () => {
    if (!window.confirm(`Delete the chapter ${c.title}? Everything logged in it stays in your log.`)) return;
    try { await api(`/chapters/${c.id}`, "DELETE"); router.push("/chapters/"); announceChange(); toast({ text: `Deleted ${c.title}. Its entries are still in your log.` }); } catch (e) { toast({ text: (e as Error).message }); }
  };
  const tools = <><button className="btn" onClick={() => setForm("edit")}>Edit</button><Menu><button onClick={() => setForm("inside")}>{trip ? "Add a stop" : "Add a chapter inside"}</button><button className="bad" onClick={remove}>Delete {CHAPTER_TYPES[c.type].toLowerCase()}</button></Menu></>;
  const aside = <aside>
    {c.goal && <section><h2>Goal</h2><p>{c.goal}</p></section>}
    {c.note && <section><h2>Note</h2><p className="prose">{c.note}</p></section>}
    {people.length > 0 && <section><h2>With</h2><People names={people.map((name) => [name, counts.get(name) ?? 0])} /></section>}
    {!trip && <section><h2>What counts</h2><p>{c.rule_category || c.rule_word ? `Anything${c.rule_category ? ` in ${kind(c.rule_category)}` : ""}${c.rule_word ? ` that mentions “${c.rule_word}”` : ""}.` : "Only entries you add yourself."}</p><button className="lk" onClick={() => setForm("edit")}>Change</button></section>}
    {data.overlapping.length > 0 && <section><h2>At the same time</h2><div className="mini">{data.overlapping.map((o) => <Link key={o.id} href={`/chapter/?id=${o.id}`}><span>{o.title}</span><small>{dayMonth(o.start_day)}</small></Link>)}</div></section>}
  </aside>;
  return <>
    <Crumb href={data.parent ? `/chapter/?id=${data.parent.id}` : "/chapters/"}>{data.parent?.title ?? "Chapters"}</Crumb>
    {trip ? <>
      <div className="hero"><header className="top"><div><small>{CHAPTER_TYPES[c.type]}, {state}</small><h1>{c.title}</h1><p>{dates}{c.people.length > 0 && `, with ${c.people.join(" and ")}`}{c.place && <>, <Link href={`/place/?id=${c.place.id}`}>{c.place.name}</Link></>}</p></div><div className="tools keepline">{tools}</div></header>
        {length > 1 && length <= 60 && <div className="prog" aria-hidden="true">{daysFrom(c.start_day, length).map((d) => <i key={d} className={d <= today ? "on" : ""} />)}</div>}</div>
      <Itinerary chapter={c} entries={data.entries.filter((e) => e.status !== "skipped")} stops={data.children} today={today} />
      <div className="two">{summary.logged_minutes > 0 ? <section><h2>{hoursText(summary.logged_minutes)} logged over {count(summary.entries, "entry", "entries")}</h2><Mix minutes={summary.category_minutes} /></section> : <section><p className="dim">{running || c.start_day > today ? "Plans and entries on these days show up here by themselves." : "No times logged on these days."}</p></section>}{aside}</div>
    </> : <>
      <Head title={c.title} lead={`${CHAPTER_TYPES[c.type]}, ${dates}. ${state.replace(/^./, (x) => x.toUpperCase())}.`}>{tools}</Head>
      <h2>{count(days, "day")}{running ? " so far" : ""}, {count(done.length, "entry", "entries")}</h2>
      {c.start_day <= today && <><Weeks chapter={c} entries={data.entries} today={today} /><p className="dim gridnote">Each column is a week, Monday at the top.{c.rule_category === "exercise" && " Distance and pace are in Fitlog."}</p></>}
      {data.children.length > 0 && <section><h2>Inside</h2><div className="mini">{data.children.map((x) => <Link key={x.id} href={`/chapter/?id=${x.id}`}><span>{x.title}</span><small>{span(x.start_day, x.end_day, today)}</small></Link>)}</div></section>}
      <div className="cols"><EntryRows entries={[...data.entries].reverse()} today={today} />{aside}</div>
    </>}
    {form && <ChapterForm key={form} chapter={form === "edit" ? c : undefined} inside={form === "inside" ? c : undefined} today={today} close={() => setForm(null)} done={(next) => { setForm(null); if (form === "inside") router.push(`/chapter/?id=${next}`); }} />}
  </>;
}
