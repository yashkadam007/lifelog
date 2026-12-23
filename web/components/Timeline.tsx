"use client";
import Link from "next/link";
import { useState } from "react";
import { announceChange, api } from "@/lib/api";
import { lanes } from "@/lib/lanes";
import { clock, clockRange, duration, entryName, entryWhen, hourLabel, km } from "@/lib/time";
import type { DayView, Entry, Status } from "@/lib/types";
import { useShell } from "./Shell";

const HOUR = 36;
const LEAST = 24; // pixels, so a ten-minute call can still be read and tapped

interface Block { entry: Entry; start: number; end: number; shown: number }

export function Timeline({ view }: { view: DayView }) {
  const { log, toast } = useShell();
  const [night, setNight] = useState(false);
  const isToday = view.day === view.today;
  const block = (entry: Entry, offset: number): Block => {
    const start = Math.max((entry.start_min ?? 0) - offset, 0);
    const until = entry.end_min ?? (entry.status === "ongoing" && isToday ? Math.max(view.now_min, start) : (entry.start_min ?? 0) + 30);
    const end = Math.min(until - offset, 1440);
    return { entry, start, end, shown: Math.max(end, start + (LEAST / HOUR) * 60) };
  };
  const blocks = [
    ...view.carried.map((e) => block(e, 1440)),
    ...view.entries.filter((e) => e.start_min !== null && e.status !== "skipped").map((e) => block(e, 0)),
    ...view.tasks.filter(t=>t.day===view.day&&t.planned_min!==null).map(task=>{
      const start=task.planned_min!,end=start+task.estimate_min!;
      return {task,start,end,shown:Math.max(end,start+LEAST/HOUR*60)};
    }),
  ];
  const untimed = view.entries.filter((e) => e.start_min === null && e.status !== "skipped");
  const skipped = view.entries.filter((e) => e.status === "skipped");
  const early = blocks.some((b) => b.start < 360);
  const from = night || early ? 0 : 6;
  const top = (minutes: number) => ((minutes - from * 60) / 60) * HOUR;
  const hours = Array.from({ length: Math.floor((24 - from) / 2) + 1 }, (_, i) => from + i * 2);

  const setStatus = async (entry: Entry, status: Status) => {
    try {
      await api(`/entries/${entry.id}`, "PATCH", { status });
      announceChange();
      toast({ text: status === "happened" ? `Logged ${entry.title}` : `Skipped ${entry.title}`, undo: async () => { await api(`/entries/${entry.id}`, "PATCH", { status: entry.status }); announceChange(); } });
    } catch (error) { toast({ text: (error as Error).message }); }
  };

  return (
    <section className="panel timeline" aria-label="Day timeline">
      {untimed.length > 0 && <div className="anytime"><b>Any time</b>{untimed.map((e) =>
        <Link key={e.id} href={`/entry/?id=${e.id}`} className={`tag c-${e.category} ${e.status}`}>{entryName(e)}{e.distance_km ? ` · ${km(e.distance_km)}` : ""}{e.part_of_day ? ` · ${e.part_of_day}` : ""}{e.minutes ? ` · ${duration(e.minutes)}` : ""}</Link>)}</div>}
      {!early && <button className="empty-hours" onClick={() => setNight(!night)}>Midnight – 6 AM · nothing logged · {night ? "hide" : "show"}</button>}
      <div className="hours" style={{ height: (24 - from) * HOUR }}>
        {hours.map((h) => <div key={h} className="hour" style={{ top: top(h * 60) }}><span>{hourLabel(h)}</span></div>)}
        <div className="track">
          {view.gaps.map((g) => top(g.end) - top(g.start) >= 26 && g.start >= from * 60 && <button key={g.start} className="gap" style={{ top: top(g.start) + 2, height: top(g.end) - top(g.start) - 4 }}
            onClick={() => log({ day: view.day, text: ` ${clock(g.start).toLowerCase()} to ${clock(g.end).toLowerCase()}` })}>{clockRange(g.start, g.end)} is empty · fill it</button>)}
          {lanes(blocks, (b) => b.start, (b) => b.shown).map(({ item, lane, of }) => {
            const {start,end,shown}=item;
            const height = top(shown) - top(start);
            if ("task" in item) return <Link href="/todo/" key={item.task.id} className={`block planned c-${item.task.category??"other"}`}
              style={{top:top(start),height:height-2,left:`${lane/of*100}%`,width:`calc(${100/of}% - 2px)`}}>
              <strong>To do · {item.task.title} · {clockRange(start,end)}</strong>
            </Link>;
            const {entry}=item;
            const planned = entry.status === "planned";
            const due = planned && (view.day < view.today || (isToday && start <= view.now_min));
            return <div key={entry.id} className={`block c-${entry.category} ${entry.status}`} style={{ top: top(start), height: height - 2, left: `${(lane / of) * 100}%`, width: `calc(${100 / of}% - ${lane < of - 1 ? 5 : 0}px)` }}>
              <Link href={`/entry/?id=${entry.id}`}>
                <strong>{planned && height < 44 ? "Planned · " : ""}{entryName(entry)}{height < 34 && of === 1 ? ` · ${entryWhen(entry)}` : ""}</strong>
                {height >= 34 && <small>{planned ? "Planned · " : ""}{entryWhen(entry)}{entry.distance_km ? ` · ${km(entry.distance_km)}` : ""}{(entry.end_min ?? 0) > 1440 ? (entry.day < view.day ? ", from yesterday" : ", into tomorrow") : ""}</small>}
                {height >= 56 && entry.people.length > 0 && <small>with {entry.people.join(", ")}</small>}
              </Link>
              {planned && of === 1 && (due || end - start >= 60) && <div className="confirm">
                <button onClick={() => setStatus(entry, "happened")}>It happened</button>
                <button onClick={() => setStatus(entry, "skipped")}>Skipped</button>
              </div>}
            </div>;
          })}
          {isToday && view.now_min >= from * 60 && <div className="now" style={{ top: top(view.now_min) }} aria-hidden="true" />}
        </div>
      </div>
      {skipped.length > 0 && <p className="hint">Skipped: {skipped.map((e, i) => <span key={e.id}>{i > 0 && ", "}<Link href={`/entry/?id=${e.id}`}>{e.title}</Link></span>)}</p>}
    </section>
  );
}
