"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ChapterForm } from "@/components/ChapterForm";
import { useShell } from "@/components/Shell";
import { PersonChip, Problem, Stat } from "@/components/Views";
import { announceChange, api, useApi } from "@/lib/api";
import { dateRange, dayMonth, daysBetween, entryName, hoursText, km, progress, shortDay } from "@/lib/time";
import { CHAPTER_TYPES, type ChapterDetail } from "@/lib/types";

const FEW = 14;

export default function ChapterPage() {
  const id = useSearchParams().get("id");
  const router = useRouter();
  const { toast, kind, status } = useShell();
  const [form, setForm] = useState<"edit" | "inside" | null>(null);
  const [all, setAll] = useState(false);
  const { data, error } = useApi<ChapterDetail>(id ? `/chapters/${encodeURIComponent(id)}` : null);
  if (!data) return <Problem text={error ?? (id ? undefined : "That chapter doesn't exist.")} />;
  const { chapter: c, summary, today } = data;
  const days = [...new Set(data.entries.map((e) => e.day))].reverse();
  const running = c.start_day <= today && (!c.end_day || c.end_day >= today);
  const ago = c.end_day ? daysBetween(c.end_day, today) : 0;
  const state = running ? `Happening now · ${progress(c, today)}` : c.start_day > today ? `Starts in ${daysBetween(today, c.start_day)} days` : `Finished ${ago} ${ago === 1 ? "day" : "days"} ago`;
  const length = c.end_day ? daysBetween(c.start_day, c.end_day) + 1 : daysBetween(c.start_day, today) + 1;
  const habit = c.type === "habit" || c.type === "project";
  const runs = data.entries.filter((e) => e.activity === "run" && e.status === "happened");
  const weeks = data.weekly_km.slice(-20), most = Math.max(1, ...weeks.map(([, v]) => v));
  // Whoever came along, then anyone else named in the entries.
  const here = new Map(summary.people), people: [string, number | undefined][] = [...c.people.map((name) => [name, here.get(name)] as [string, number | undefined]), ...summary.people.filter(([name]) => !c.people.includes(name))];
  const minutes = Object.entries(summary.category_minutes);
  const remove = async () => {
    if (!window.confirm(`Delete the chapter ${c.title}? Everything logged in it stays in your log.`)) return;
    try { await api(`/chapters/${c.id}`, "DELETE"); router.push("/chapters/"); toast({ text: `Deleted ${c.title}. Its entries are still in your log.` }); } catch (e) { toast({ text: (e as Error).message }); }
  };
  return <>
    <p className="crumbs"><Link href="/chapters/">All chapters</Link>{data.parent && <> › <Link href={`/chapter/?id=${data.parent.id}`}>{data.parent.title}</Link></>}</p>
    <header className="head"><div><div className="row"><span className={`pill t-${c.type}`}>{CHAPTER_TYPES[c.type]}</span><span className="pill tone-grey">{state}</span></div><h1>{c.title}</h1>
      <span>{dateRange(c.start_day, c.end_day)}{c.people.length > 0 && ` · with ${c.people.join(", ")}`}{c.place && <> · <Link href={`/place/?id=${c.place.id}`}>{c.place.path.join(", ")}</Link></>}</span></div>
      <div className="head-tools"><button className="button" onClick={() => setForm("inside")}>Add a chapter inside</button><button className="button" onClick={() => setForm("edit")}>Edit</button><button className="button danger" onClick={remove}>Delete</button></div></header>
    <div className="stats">
      {habit && runs.length > 0 ? <><Stat value={runs.length} label="runs" /><Stat value={km(summary.run_km)} label="so far" /><Stat value={km(Math.max(...runs.map((r) => r.distance_km ?? 0)))} label="longest" /><Stat value={hoursText(summary.logged_minutes)} label="logged" /></>
        : <><Stat value={length > 0 ? length : "–"} label="days" /><Stat value={summary.entries} label="entries" /><Stat value={hoursText(summary.logged_minutes)} label="logged" /><Stat value={summary.run_km ? km(summary.run_km) : people.length} label={summary.run_km ? "run" : "people"} /></>}
    </div>
    {data.children.length > 0 && <section className="panel"><h2>Inside this chapter</h2><div className="stops">{data.children.map((child) => <Link key={child.id} href={`/chapter/?id=${child.id}`} style={{ flexGrow: child.end_day ? daysBetween(child.start_day, child.end_day) + 1 : 1 }}><strong>{child.title}</strong><small>{dateRange(child.start_day, child.end_day).replace(/ \d{4}$/, "")}</small></Link>)}</div></section>}
    {habit && runs.length > 0 && <section className="panel"><h2>Kilometres per week</h2><div className="bars" role="img" aria-label={`Weekly kilometres: ${weeks.map(([d, v]) => `${dayMonth(d)} ${v}`).join(", ")}`}>{weeks.map(([week, v]) => <div key={week} title={`Week of ${dayMonth(week)}`}><small>{v ? Math.round(v) : ""}</small><i style={{ height: `${(v / most) * 100}%` }} /></div>)}</div>
      <p className="hint">{dayMonth(weeks[0][0])} to {dayMonth(weeks[weeks.length - 1][0])}, one bar per week.</p></section>}
    <div className="columns">
      <section className="panel list days">{days.length === 0 && <p className="hint">Nothing logged in this chapter yet.</p>}
        {(all ? days : days.slice(0, FEW)).map((day) => <div key={day}><Link href={`/?day=${day}`}><strong>{shortDay(day)}</strong></Link><div className="row">{data.entries.filter((e) => e.day === day).map((e) => <Link key={e.id} href={`/entry/?id=${e.id}`} className={`tag c-${e.category} ${e.status}`}>{entryName(e)}{e.distance_km ? ` · ${km(e.distance_km)}` : ""}</Link>)}</div></div>)}
        {days.length > FEW && <button className="link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${days.length} days`}</button>}</section>
      <aside>
        {c.goal && <section className="panel"><h2>Goal</h2><p className="prose">{c.goal}</p></section>}
        {minutes.length > 0 && <section className="panel"><h2>Where the time went</h2>{minutes.map(([key, m]) => <div className="share" key={key}><span>{kind(key)}</span><b>{hoursText(m)}</b><div className={`bar c-${key}`}><i style={{ width: `${(m / minutes[0][1]) * 100}%` }} /></div></div>)}<p className="hint">{status?.preferences.overlap === "both" ? "Things done at the same time each count the full hour." : "Things done at the same time share the hour."}</p></section>}
        {people.length > 0 && <section className="panel"><h2>People</h2><div className="row">{people.slice(0, 12).map(([name, n]) => <PersonChip key={name} name={name} count={n} />)}</div></section>}
        {data.overlapping.length > 0 && <section className="panel"><h2>At the same time</h2>{data.overlapping.map((o) => <Link className="line" key={o.id} href={`/chapter/?id=${o.id}`}><span>{o.title}</span><small>{dateRange(o.start_day, o.end_day)}</small></Link>)}</section>}
        {habit && <section className="panel"><h2>What counts</h2><p className="hint">{c.rule_category || c.rule_word ? `Any entry${c.rule_category ? ` in ${kind(c.rule_category)}` : ""}${c.rule_word ? ` that mentions “${c.rule_word}”` : ""} during these dates.` : "Only entries you add yourself."}</p><button className="link" onClick={() => setForm("edit")}>Change</button></section>}
      </aside>
    </div>
    {form && <ChapterForm key={form} chapter={form === "edit" ? c : undefined} inside={form === "inside" ? c : undefined} today={today} close={() => setForm(null)} done={(next) => { setForm(null); if (form === "inside") router.push(`/chapter/?id=${next}`); }} />}
  </>;
}
