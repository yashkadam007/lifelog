"use client";
import Link from "next/link";
import { api } from "@/lib/api";
import { usePhone } from "@/lib/phone";
import { clock, daysBetween, duration, entryName, km } from "@/lib/time";
import type { DayView, Entry } from "@/lib/types";
import { Icon } from "./Icon";
import { finishLabel } from "./Ongoing";
import { useShell } from "./Shell";
import { useAct, useEntryChange } from "./Views";

interface Item { key: string; href: string; start: number; end: number; /** False when nobody said when it ended. */ ends: boolean; category: string; title: string; sub: string; status: string; entry?: Entry }
type Row = { item: Item; y: number; height: number };
const FOLD = 30; // a shorter gap isn't worth a line
const GAP = 44;

function read(view: DayView): Item[] {
  const isToday = view.day === view.today;
  const from = (e: Entry, carried: boolean): Item => {
    const start = carried ? 0 : e.start_min!, live = e.status === "ongoing" && isToday;
    const end = e.end_min !== null ? e.end_min - (carried ? 1440 : 0) : live ? Math.max(view.now_min, start) : start + 30;
    const sub = [carried && "From the night before", e.status === "planned" && "Planned", e.distance_km && km(e.distance_km), e.foods.join(", "), e.people.length && `with ${e.people.join(" and ")}`].filter(Boolean).join(" · ");
    return { key: e.id, href: `/entry/?id=${e.id}`, start, end, ends: e.end_min !== null, category: e.category, title: (e.starred ? "★ " : "") + entryName(e), sub, status: e.status, entry: e };
  };
  return [
    ...view.carried.map((e) => from(e, true)),
    ...view.entries.filter((e) => e.start_min !== null && e.status !== "skipped").map((e) => from(e, false)),
    ...view.tasks.filter((t) => t.day === view.day && t.planned_min !== null).map((t): Item => ({ key: t.id, href: `/todo/?open=${t.id}`, start: t.planned_min!, end: t.planned_min! + t.estimate_min!, ends: true, category: t.category ?? "other", title: t.title, sub: "To-do", status: "planned" })),
  ].sort((a, b) => a.start - b.start || b.end - a.end);
}

export function Confirm({ entry }: { entry: Entry }) {
  const change = useEntryChange();
  return <div className="acts"><button className="btn solid" onClick={() => change(entry, { status: "happened" }, `Logged ${entry.title}`)}>It happened</button><button className="btn" onClick={() => change(entry, { status: "skipped" }, `Skipped ${entry.title}`)}>Skipped</button></div>;
}

/** Each entry gets a row. Bars run from their row to where they end, so time stays in proportion but empty hours fold up. */
export function Spine({ view }: { view: DayView }) {
  const phone = usePhone(), { log } = useShell(), act = useAct();
  const items = read(view), isToday = view.day === view.today, now = view.now_min;
  const left = phone ? 70 : 82, lane = phone ? 30 : 34;
  const groups: { items: Item[]; start: number; end: number }[] = [];
  for (const item of items) {
    const group = groups.at(-1);
    if (group && item.start < group.end) { group.items.push(item); group.end = Math.max(group.end, item.end); }
    else groups.push({ items: [item], start: item.start, end: item.end });
  }
  const askable = (e?: Entry) => !!e && e.status === "planned" && daysBetween(e.day, view.today) >= 0 && (e.day < view.today || (e.start_min ?? 0) <= now);
  const skip = (gap: [number, number], on: boolean) => act(() => api(`/journal/${view.day}`, "PATCH", { skipped: on ? [...view.skipped, gap] : view.skipped.filter(([a, b]) => a !== gap[0] || b !== gap[1]) }));
  const out: React.ReactNode[] = [];
  let y = 0;
  const gap = (start: number, end: number) => {
    if (end - start < FOLD) return;
    const ahead = view.day > view.today || (isToday && start >= now), quiet = view.skipped.some(([a, b]) => a === start && b === end), size = duration(end - start);
    out.push(<div key={`gap${start}`} className="g" style={{ top: y + 4 }}>{quiet ? <><span>{size}, nothing to add</span><button onClick={() => skip([start, end], false)}>Ask again</button></>
      : <><button className="open" onClick={() => log({ day: view.day, text: ` ${clock(start).toLowerCase()} to ${clock(end).toLowerCase()}` })}>{size} {ahead ? "free" : "open"} <u>{ahead ? "Plan something" : "Fill it in"}</u></button>{!ahead && <button onClick={() => skip([start, end], true)}>Skip</button>}</>}</div>);
    y += GAP;
  };
  let marked = !isToday;
  const mark = () => { out.push(<div key="now" className="now" style={{ top: y + 4 }}><span>{clock(now)}</span></div>); y += 30; marked = true; };
  let previous: number | null = null;
  for (const group of groups) {
    if (!marked && group.start > now) {
      if (previous !== null) gap(previous, now);
      mark();
      if (previous !== null) gap(Math.max(previous, now), group.start);
    } else if (previous !== null) gap(previous, group.start);
    const anchors: [number, number][] = [], rows: Row[] = [];
    for (const item of group.items) {
      if (anchors.at(-1)?.[0] !== item.start) anchors.push([item.start, y]);
      const height = Math.max(phone && askable(item.entry) ? 100 : 60, Math.min(112, 34 + (item.end - item.start) * .3));
      rows.push({ item, y, height });
      y += height;
    }
    const bottomY = y;
    anchors.push([Math.max(group.end, anchors.at(-1)![0] + 1), bottomY]);
    const at = (minute: number) => {
      for (let i = 1; i < anchors.length; i++) if (minute <= anchors[i][0]) { const [a, ya] = anchors[i - 1], [b, yb] = anchors[i]; return ya + ((minute - a) / (b - a)) * (yb - ya); }
      return bottomY;
    };
    const ends: number[] = [];
    for (const { item, y: top } of rows) {
      const bottom = Math.max(at(item.end) - 6, top + 30);
      let l = ends.findIndex((v) => v <= top);
      if (l < 0) l = ends.length;
      ends[l] = bottom;
      const live = item.status === "ongoing", ask = askable(item.entry);
      out.push(<div key={item.key} className="row1">
        <div className="t" style={{ top }}>{clock(item.start)}<small>{live ? (isToday ? "now" : "") : item.ends ? clock(item.end) : ""}</small></div>
        <Bar item={item} top={top} height={bottom - top} left={left + l * lane} />
        <div className={`r ${ask ? "asking" : ""}`} style={{ top, left: left + (l + 1) * lane + 8 }}><Link href={item.href}><strong>{item.title}</strong>{item.sub && <small>{item.sub}</small>}</Link>
          {ask ? <Confirm entry={item.entry!} /> : live ? <button className="btn solid" onClick={() => log({ finish: item.entry })}>{finishLabel(item.entry!)}</button> : item.ends && <span className="d">{duration(item.end - item.start)}</span>}</div>
      </div>);
    }
    previous = group.end;
  }
  if (!marked && items.length) { if (previous !== null) gap(previous, now); mark(); }
  if (!items.length) return null;
  return <section className="spine" aria-label="Day timeline" style={{ height: y }}>{out}</section>;
}

function Bar({ item, top, height, left }: { item: Item; top: number; height: number; left: number }) {
  const { icon } = useShell();
  return <div className={`b c-${item.category} ${item.status}`} style={{ top, height, left }}><Icon name={icon(item.category)} size={16} /></div>;
}
