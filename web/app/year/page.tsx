"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useShell } from "@/components/Shell";
import { Problem, Shares, Stat } from "@/components/Views";
import { announceChange, api, useApi } from "@/lib/api";
import { lanes } from "@/lib/lanes";
import { dateRange, dayMonthYear, daysBetween, hoursText, km, periodName } from "@/lib/time";
import type { Chapter, Overlap, YearView } from "@/lib/types";

const LABEL_DAYS = 48; // a short trip still needs room for its name

function Chapters({ title, chapters, year }: { title: string; chapters: Chapter[]; year: number }) {
  if (!chapters.length) return null;
  const first = `${year}-01-01`;
  const placed = lanes(chapters.map((c) => {
    const from = Math.max(0, daysBetween(first, c.start_day)), to = c.end_day ? Math.min(365, daysBetween(first, c.end_day) + 1) : 365;
    const width = Math.max(to - from, LABEL_DAYS), left = Math.min(from, 366 - width);
    return { c, left, width };
  }), (x) => x.left, (x) => x.left + x.width);
  return <><small>{title}</small><div className="year-lanes" style={{ height: Math.max(...placed.map((p) => p.lane + 1)) * 26 }}>
    {placed.map(({ item: { c, left, width }, lane }) => <Link key={c.id} href={`/chapter/?id=${c.id}`} title={`${c.title}, ${dateRange(c.start_day, c.end_day)}`} className={`span t-${c.type}`} style={{ top: lane * 26, left: `${(left / 366) * 100}%`, width: `calc(${(width / 366) * 100}% - 3px)` }}>{c.title}</Link>)}</div></>;
}

/** On a phone the strip is wider than the screen, so open it at the latest months. */
const toLatest = (strip: HTMLElement | null) => { if (strip) strip.scrollLeft = strip.scrollWidth; };

export default function Year() {
  const asked = useSearchParams().get("year");
  const { kind, status, toast } = useShell();
  const year = asked === "all" ? null : asked && /^\d{4}$/.test(asked) ? Number(asked) : status && Number(status.today.slice(0, 4));
  const { data, error } = useApi<YearView>(year === undefined ? null : year === null ? "/year" : `/year?year=${year}`);
  if (!data) return <Problem text={error} />;
  const { summary } = data;
  const choose = async (overlap: Overlap) => { try { await api("/preferences", "PATCH", { overlap }); announceChange(); } catch (e) { toast({ text: (e as Error).message }); } };
  const most = Math.max(1, ...data.periods.map((p) => p.run_km));
  const chapters = data.chapters.filter((c) => !c.parent_id);
  const cap = (n: number) => n >= .1 ? Math.round(n * 100) : Math.round(n * 1000) / 10;
  return <>
    <Problem text={error} />
    <header className="head"><div><span>{dayMonthYear(data.start)} – {dayMonthYear(data.end)} · {summary.entries.toLocaleString("en-GB")} entries</span><h1>{data.year ?? "All time"}</h1></div>
      <div className="head-tools"><div className="tabs">{[...data.years].reverse().slice(0, 4).map((y) => <Link key={y} href={`/year/?year=${y}`} aria-current={data.year === y ? "page" : undefined}>{y}</Link>)}<Link href="/year/?year=all" aria-current={data.year === null ? "page" : undefined}>All time</Link></div></div></header>
    <div className="stats"><Stat value={summary.run_km ? km(summary.run_km) : "–"} label={`over ${data.runs} ${data.runs === 1 ? "run" : "runs"}`} /><Stat value={data.days_away} label="days on trips" /><Stat value={data.new_places} label="new places" /><Stat value={hoursText(summary.logged_minutes)} label="logged" /></div>
    {data.year !== null && chapters.length > 0 && <section className="panel year-chapters"><h2>Chapters across the year</h2><div key={data.year} ref={toLatest}><div>
      <div className="year-months">{Array.from({ length: 12 }, (_, i) => <span key={i}>{periodName(`${data.year}-${String(i + 1).padStart(2, "0")}`)}</span>)}</div>
      <Chapters title="Trips and home visits" year={data.year} chapters={chapters.filter((c) => c.type === "trip" || c.type === "home")} />
      <Chapters title="Projects and habits" year={data.year} chapters={chapters.filter((c) => c.type === "project" || c.type === "habit")} />
    </div></div></section>}
    <div className="columns">
      <div className="stack">
        <section className="panel"><div className="split"><h2>Where your logged time went</h2><div className="row">{([["split", "Split the time"], ["both", "Count both"]] as const).map(([key, name]) => <button key={key} className="chip small" aria-pressed={data.overlap === key} onClick={() => choose(key)}>{name}</button>)}</div></div>
          {summary.entries ? <Shares rows={Object.entries(summary.category_minutes).map(([key, value]) => ({ key, name: kind(key), value, href: `/search/?q=${encodeURIComponent(`${kind(key)} ${data.year ? `in ${data.year}` : ""}`.trim())}` }))} show={hoursText} /> : null}
          <p className="hint">{data.overlap === "split" ? "An hour of running with an audiobook counts as 30 minutes each." : "An hour of running with an audiobook counts as a full hour of both."} Timed entries cover {cap(data.waking_share)}% of your waking hours. What you didn’t log is left out.</p></section>
        {summary.run_km > 0 && <section className="panel"><h2>Kilometres run, by {data.year ? "month" : "year"}</h2><div className="bars" role="img" aria-label={data.periods.map((p) => `${periodName(p.label)} ${p.run_km}`).join(", ")}>{data.periods.map((p) => <div key={p.label}><small>{p.run_km ? Math.round(p.run_km) : ""}</small><i style={{ height: `${(p.run_km / most) * 100}%` }} /><small>{periodName(p.label)}</small></div>)}</div></section>}
      </div>
      <aside>
        <section className="panel"><h2>Most time with</h2>{data.people.slice(0, 8).map((p) => <Link key={p.name} className="line" href={`/person/?id=${encodeURIComponent(p.name)}`}><span>{p.name}</span><small>{p.minutes ? hoursText(p.minutes) : `${p.times} ${p.times === 1 ? "time" : "times"}`}</small></Link>)}
          {!data.people.length && <p className="hint">Nobody yet. Say who you were with, like “dinner with Sam”.</p>}</section>
      </aside>
    </div>
  </>;
}
