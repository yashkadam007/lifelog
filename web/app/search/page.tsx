"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { useShell } from "@/components/Shell";
import { EntryList, PersonChip, Problem, Stat } from "@/components/Views";
import { useApi } from "@/lib/api";
import { awayText, dateRange, dayMonthYear, duration, hoursText, km, longDay } from "@/lib/time";
import type { SearchResults } from "@/lib/types";

const TRIES = ["every run over 15 km", "what did I do last month", "when did I last go to the gym", "runs this year"];

export default function Search() {
  const { status, kind } = useShell();
  const asked = useSearchParams().get("q") ?? "";
  const [text, setText] = useState(asked);
  const [query, setQuery] = useState(asked);
  const [without, setWithout] = useState<string[]>([]);
  useEffect(() => { setText(asked); setQuery(asked); setWithout([]); }, [asked]);
  useEffect(() => {
    const wait = setTimeout(() => {
      const next = text.trim();
      if (next === query) return;
      setQuery(next); setWithout([]);
      window.history.replaceState(null, "", next ? `/search/?q=${encodeURIComponent(next)}` : "/search/");
    }, 350);
    return () => clearTimeout(wait);
  }, [text, query]);
  const { data, error } = useApi<SearchResults>(query ? `/search?q=${encodeURIComponent(query)}&without=${without.join(",")}` : null);
  const q = data?.query;
  const range = (least: number | null, most: number | null, show: (n: number) => string, unit: string) => {
    const lower = q?.strict.includes("least_" + unit), upper = q?.strict.includes("most_" + unit);
    if (least !== null && most !== null && !lower && !upper && unit === "km" && most - least === 1) return `about ${show((least + most) / 2)}`;
    return [least === null ? "" : `${lower ? "over" : "at least"} ${show(least)}`, most === null ? "" : `${upper ? "under" : "at most"} ${show(most)}`].filter(Boolean).join(", ");
  };
  const when = q && (q.start && q.end ? dateRange(q.start, q.end) : q.start ? `since ${dayMonthYear(q.start)}` : q.end ? `until ${dayMonthYear(q.end)}` : null);
  const chips = q ? ([
    ["what", "What", [q.activity, q.category && kind(q.category), ...q.words].filter(Boolean).join(", ")], ["with", "With", q.people.join(", ")], ["where", "Where", q.place], ["when", "When", when],
    ["distance", "Distance", range(q.least_km, q.most_km, km,"km")], ["length", "Length", range(q.least_minutes, q.most_minutes, duration,"minutes")],
  ] as [string, string, string | null][]).filter(([, , value]) => value) : [];
  const others = data?.summary.people.filter(([name]) => !q?.people.includes(name)) ?? [];
  return <>
    <Problem text={error} />
    <header className="head"><div><h1>Search</h1></div></header>
    <form className="ask" role="search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}><Icon name="search" size={20} /><input aria-label="Search your life" type="search" autoFocus={!asked} value={text} maxLength={300} placeholder="Dinners with Sam last year" onChange={(e) => setText(e.target.value)} /></form>
    {!query && <section><h2 className="eyebrow">Try asking</h2><div className="row">{TRIES.map((t) => <button key={t} className="chip" onClick={() => setText(t)}>{t}</button>)}</div></section>}
    {data && <>
      <div className="row understood"><small>{chips.length ? "Understood as" : "Nothing to look for yet. Try a word, a person, a place or a date."}</small>
        {chips.map(([key, name, value]) => <button key={key} className="chip small" aria-label={`Remove ${name}: ${value}`} onClick={() => setWithout([...without, key])}><small>{name}</small> {value} <Icon name="close" size={12} /></button>)}
        {without.length > 0 && <button className="link" onClick={() => setWithout([])}>Put back</button>}</div>
      {q?.wants_latest && data.last_day && status && <section className="panel answer"><strong>{longDay(data.last_day)}</strong><small>{awayText(data.last_day, status.today)}</small></section>}
      {chips.length > 0 && <div className="columns">
        <div className="stack">
          {data.chapters.map((c) => <Link key={c.id} href={`/chapter/?id=${c.id}`} className="also"><strong>{c.title}</strong><span>{dateRange(c.start_day, c.end_day)}</span></Link>)}
          {data.entries.length ? <EntryList key={`${query}${without}`} entries={data.entries} /> : <section className="panel empty"><strong>Nothing found</strong><p>{chips.length > 1 ? "Tap one of the filters above to take it off." : "Try fewer words, or a different one."}</p></section>}
        </div>
        {data.entries.length > 0 && <aside>
          <div className="stats two"><Stat value={data.summary.entries} label={data.summary.entries === 1 ? "entry" : "entries"} /><Stat value={hoursText(data.summary.logged_minutes)} label="in total" />
            {data.summary.run_km > 0 && <Stat value={km(data.summary.run_km)} label="run" />}{data.first_day && <Stat value={data.first_day.slice(0, 4)} label="first one" />}</div>
          {others.length > 0 && <section className="panel"><h2>Also there</h2><div className="row">{others.slice(0, 10).map(([name, n]) => <PersonChip key={name} name={name} count={n} />)}</div></section>}
        </aside>}
      </div>}
    </>}
  </>;
}
