"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { useShell } from "@/components/Shell";
import { FreeAnswer, planningQuestion } from "@/components/Planner";
import { ChapterLines, count, EntryRows, Head, People, Problem, Units } from "@/components/Views";
import { useApi } from "@/lib/api";
import { awayText, dateRange, dayMonthYear, duration, fullDay, hoursText, km } from "@/lib/time";
import type { SearchResults } from "@/lib/types";

const TRIES = ["When did I last change my bike oil?", "How many times did I go out last month?", "What can I get done this Sunday?", "How far did I run this year?"];

/** The answer to the question, in a sentence. Without a question, how much was found. */
function answer(data: SearchResults, today: string) {
  const { intent, summary, first_day, last_day, count: times, days, distance } = data;
  if (data.incomplete && (intent === "distance" || data.query.least_km !== null || data.query.most_km !== null)) return null;
  const on = intent === "first" ? first_day : intent === "last" ? last_day : null, spent = summary.logged_minutes ? duration(summary.logged_minutes) : "";
  if (on) return <><Link href={`/?day=${on}`}>{fullDay(on, today)}</Link>, {awayText(on, today)}.</>;
  if (!times && !data.entries.length && !data.chapters.length) return intent ? "Never, as far as your log knows." : "Nothing found.";
  if (intent === "days") return `${count(days, "day")}.`;
  if (intent === "duration") return spent ? `${spent} over ${count(times, "time")}.` : `${count(times, "time")}, with no lengths logged.`;
  if (intent === "distance") return distance ? `${km(distance)} over ${count(times, "time")}.` : "No distance logged.";
  return `${count(times, "time")}${spent ? `, ${hoursText(summary.logged_minutes)} in all` : ""}.`;
}

export default function Search() {
  const { status, kind } = useShell();
  const params=useSearchParams();
  const asked = params.get("q") ?? "";
  const previous=params.get("previous")??"";
  const [follow,setFollow]=useState("");
  const [text, setText] = useState(asked);
  const [query, setQuery] = useState(asked);
  const [without, setWithout] = useState<string[]>([]);
  // What each filter said when it was taken off, so it can be put back.
  const [gone, setGone] = useState<Record<string, [string, string, string]>>({});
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
  const plan=status&&planningQuestion(query,status.today);
  const { data, error } = useApi<SearchResults>(query&&!plan ? `/search?q=${encodeURIComponent(query)}&without=${without.join(",")}&previous=${encodeURIComponent(previous)}` : null);
  const q = data?.query;
  const range = (least: number | null, most: number | null, show: (n: number) => string, unit: string) => {
    const lower = q?.strict.includes("least_" + unit), upper = q?.strict.includes("most_" + unit);
    if (least !== null && most !== null && !lower && !upper && unit === "km" && most - least === 1) return `about ${show((least + most) / 2)}`;
    return [least === null ? "" : `${lower ? "over" : "at least"} ${show(least)}`, most === null ? "" : `${upper ? "under" : "at most"} ${show(most)}`].filter(Boolean).join(", ");
  };
  const when = q && (q.start && q.end ? dateRange(q.start, q.end) : q.start ? `since ${dayMonthYear(q.start)}` : q.end ? `until ${dayMonthYear(q.end)}` : null);
  const chips = q ? ([
    ["tasks", "Type", q.completions?"Completed to-dos":null],
    ["what", "What", [q.activity, q.category && kind(q.category), ...q.words].filter(Boolean).join(", ")], ["with", "With", q.people.join(", ")], ["where", "Where", q.place], ["when", "When", when],
    ["distance", "Distance", range(q.least_km, q.most_km, km,"km")], ["length", "Length", range(q.least_minutes, q.most_minutes, duration,"minutes")],
  ] as [string, string, string | null][]).filter(([, , value]) => value) : [];
  const { today } = status ?? { today: "" }, reply = data && chips.length > 0 && today ? answer(data, today) : null, also = data?.summary.people.filter(([name]) => !q?.people.includes(name)) ?? [];
  const off = without.map((key) => gone[key]).filter(Boolean);
  const narrow = data && data.entries.length > 5 && !previous ? [!q?.start && !q?.end && "this year", !q?.people.length && also[0] && `with ${also[0][0]}`].filter((x): x is string => !!x) : [];
  return <>
    <Problem text={error} />
    <Head title="Search" />
    <form className="srch" role="search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}><Icon name="search" /><input aria-label="Search your life" type="search" autoFocus={!asked} value={text} maxLength={300} placeholder="Dinners with Sam last year" onChange={(e) => setText(e.target.value)} /></form>
    {!query && <section><h2>Try asking</h2><div className="wrap">{TRIES.map((t) => <button key={t} className="chip" onClick={() => setText(t)}>{t}</button>)}</div></section>}
    {plan && status && <FreeAnswer key={query} day={plan.day} today={status.today} minutes={plan.minutes} />}
    {data && <>
      {previous && <p className="dim">Following up on “{previous}”. <Link className="text" href={`/search/?q=${encodeURIComponent(previous)}`}>Back to that</Link></p>}
      <div className="wrap understood"><small>{chips.length || off.length ? "Looking for" : "Nothing to look for yet. Try a word, a person, a place or a date."}</small>
        {chips.map(([key, name, value]) => <button key={key} className="chip set" aria-label={`Remove ${name}: ${value}`} onClick={() => { setGone({ ...gone, [key]: [key, name, value!] }); setWithout([...without, key]); }}><span>{name}: {value}</span><Icon name="close" size={12} /></button>)}
        {off.map(([key, name, value]) => <button key={key} className="chip off" aria-label={`Put back ${name}: ${value}`} onClick={() => setWithout(without.filter((k) => k !== key))}><span>{name}: {value}</span><Icon name="plus" size={12} /></button>)}</div>
      {data.incomplete && <p className="notice">Fitlog details are temporarily unavailable. Distance filters can only check local records.</p>}
      {reply && <p className="ans">{reply}</p>}
      {chips.length > 0 && status && <>
        {!data.entries.length && !data.chapters.length && !data.incomplete && <p className="dim">{chips.length > 1 ? "Tap a filter above to take it off." : "Try fewer words, or a different one."}</p>}
        <Units entries={data.entries} today={today} label="Matches" />
        {narrow.length > 0 && <div className="wrap narrow-by"><small>Narrow it</small>{narrow.map((t) => <button key={t} className="chip" onClick={() => setText(`${query.replace(/\?$/, "")} ${t}`)}>{t}</button>)}</div>}
        <form className="wrap follow" onSubmit={(e) => {
          e.preventDefault(); if (!follow.trim()) return;
          window.history.pushState(null, "", `/search/?q=${encodeURIComponent(follow.trim())}&previous=${encodeURIComponent(previous || query)}`);
          setFollow("");
        }}><input className="box" aria-label="Follow-up question" placeholder="Ask about these, like “what about last week?”" value={follow} maxLength={300} onChange={(e) => setFollow(e.target.value)} /><button className="btn" disabled={!follow.trim()}>Ask</button></form>
        <div className="cols"><EntryRows key={`${query}${without}`} entries={data.entries} today={today} />
          <aside>{data.chapters.length > 0 && <section><h2>Chapters</h2><ChapterLines chapters={data.chapters} today={today} /></section>}
            {also.length > 0 && <section><h2>Also there</h2><People names={also.slice(0, 10)} /></section>}</aside></div>
      </>}
    </>}
  </>;
}
