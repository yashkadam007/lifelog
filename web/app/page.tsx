"use client";
import Link from "next/link";
import { useSearchParams,useRouter } from "next/navigation";
import {useState,useEffect} from "react";
import {useSwipe} from "@/lib/swipe";
import {Favourites} from "@/components/Favourites";
import {DayList} from "@/components/DayList";
import { useApi } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { useShell } from "@/components/Shell";
import { Ongoing } from "@/components/Ongoing";
import { DayTasks } from "@/components/Tasks";
import { Review, WorkoutMatches } from "@/components/Review";
import { Timeline } from "@/components/Timeline";
import { Problem, Stepper, ViewTabs } from "@/components/Views";
import { addDays,dateRange, dayName, entryName, hoursText, isDay, longDay, progress } from "@/lib/time";
import type { DayView } from "@/lib/types";

export default function Today() {
  const asked = useSearchParams().get("day");
  const { log } = useShell();
  const { data: view, error } = useApi<DayView>(isDay(asked) ? `/day?day=${asked}` : "/day");
  const [list,setList]=useState(false);
  useEffect(()=>{setList(localStorage.getItem("lifelog.dayView")==="list");},[]);
  const router=useRouter();
  const move=(n:number)=>{if(view)router.push(`/?day=${addDays(view.day,n)}`,{scroll:false});};
  const swipe=useSwipe(()=>move(1),()=>move(-1));
  if (!view) return <Problem text={error} />;
  const { summary } = view;
  const inner = [...view.chapters].sort((a, b) => Number(b.type === "trip" || b.type === "home") - Number(a.type === "trip" || a.type === "home") || Number(!!a.parent_id) - Number(!!b.parent_id));
  const [main, ...others] = inner;
  const day = view.day === view.today ? undefined : view.day;
  return <div className="stack day-page" {...swipe}>
    <Problem text={error} />
    <header className="head">
      <div><span>{longDay(view.day)}</span><h1>{dayName(view.day, view.today)}</h1></div>
      <div className="head-tools">{day && <Link className="link" href="/" aria-label="Back to today">Today</Link>}<ViewTabs here="day" day={view.day} /><Stepper unit="day" day={view.day} /></div>
    </header>
    <div className="split">
      <div className="tabs">{["Timeline","List"].map((label,index)=><button key={label} aria-current={list===!!index?"page":undefined} onClick={()=>{setList(!!index);localStorage.setItem("lifelog.dayView",label.toLowerCase());}}>{label}</button>)}</div>
      <label className="chip pick">Jump to date<input type="date" aria-label="Jump to date" min="1900-01-01" max="2200-12-31" value={view.day} onChange={e=>{if(e.target.validity.valid&&isDay(e.target.value))router.push(`/?day=${e.target.value}`);}}/></label>
    </div>
    <Favourites day={view.day} today={view.today}/>
    <button className="ask" onClick={() => log({ day })}><Icon name="plus" size={20} /><span>Log anything, any day: “gym 6 to 8”, “ran 15 km for 2 hours on Tuesday”</span><kbd>⌘K</kbd></button>
    {view.ongoing.map((e) => <Ongoing key={e.id} entry={e} view={view} />)}
    <WorkoutMatches view={view}/>
    {view.day<=view.today && <Review key={view.day} view={view}/>}
    <div className="columns">
      {list?<DayList view={view}/>:<Timeline key={view.day} view={view} />}
      <aside>
        {main && <Link href={`/chapter/?id=${main.id}`} className={`inside t-${main.type}`}>
          <small>{view.day === view.today ? "You’re inside a chapter" : "Inside a chapter"}</small><strong>{main.title}</strong>
          <span>{dateRange(main.start_day, main.end_day)} · {progress(main, view.day)}</span></Link>}
        {others.map((c) => <Link key={c.id} href={`/chapter/?id=${c.id}`} className="also"><strong>{c.title}</strong><span>{progress(c, view.day)}</span></Link>)}
        <DayTasks view={view} />
        <section className="panel"><h2>{day ? "This day" : "Today so far"}</h2>
          <div className="quad">
            <div><b>{summary.entries}</b><span>{summary.entries === 1 ? "entry" : "entries"}</span></div>
            <div><b>{view.chapters.length}</b><span>{view.chapters.length === 1 ? "chapter" : "chapters"}</span></div>
            <div><b>{summary.people.length}</b><span>{summary.people.length === 1 ? "person" : "people"}</span></div>
            <div><b>{hoursText(summary.logged_minutes)}</b><span>logged</span></div>
          </div>
          {view.waking_minutes > 0 && <><div className="bar"><i style={{ width: `${Math.min(100, (view.logged_waking_minutes / view.waking_minutes) * 100)}%` }} /></div>
            <p className="hint">{hoursText(view.logged_waking_minutes)} of {hoursText(view.waking_minutes)} awake has a time on it.</p></>}
        </section>
        {view.on_this_day.length > 0 && <section className="panel"><h2>On this day</h2>
          {view.on_this_day.map((e) => <Link className="line" key={e.id} href={`/entry/?id=${e.id}`}><small>{e.day.slice(0, 4)}</small><span>{entryName(e)}</span></Link>)}</section>}
      </aside>
    </div>
  </div>;
}
