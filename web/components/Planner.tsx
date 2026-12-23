"use client";
import { useState } from "react";
import { announceChange, api, useApi } from "@/lib/api";
import { addDays, clock, comingWeekday, dayMonth, duration, fromInput, hoursText, shortDay, toInput, weekdayDay, weekdayName } from "@/lib/time";
import type { Options, RangeView, Task } from "@/lib/types";
import { useShell } from "./Shell";
import { Lengths } from "./Tasks";
import { count, Problem, useAct } from "./Views";
import { Icon } from "./Icon";

export function planningQuestion(text: string, today: string) {
  if (
    !/\b(?:what (?:can|could) i (?:do|get done|finish|fit)|plan (?:my |this |the )?weekend|free time|when (?:am i free|can i))\b/i.test(
      text,
    )
  )
    return null;
  const weekday = /sunday/i.test(text) ? 6 : /saturday/i.test(text) ? 5 : null;
  const day =
    weekday !== null
      ? comingWeekday(today, weekday)
      : /tomorrow/i.test(text)
        ? addDays(today, 1)
        : /weekend/i.test(text)
          ? undefined
          : today;
  const match = text.match(/\b(\d+(?:\.\d+)?|one|two|three|four|half an?)\s*(hours?|hrs?|h|minutes?|mins?)\b/i);
  const amount = match
    ? (({ one: 1, two: 2, three: 3, four: 4, "half an": 0.5 } as Record<string, number>)[match[1].toLowerCase()] ?? Number(match[1]))
    : 0;
  return { day, minutes: match ? Math.round(amount * (/^h/i.test(match[2]) ? 60 : 1)) : 0 };
}

type Block = { start: number; end: number } & ({ free: true } | { task: Task } | { title: string; category: string });
/** Free time that starts now is offered from the next quarter hour. */
const tidy = (window: { start: number; end: number }) => { const start = Math.ceil(window.start / 15) * 15; return start < window.end ? { start, end: window.end } : window; };

export function Planner({ today, initial, minutes = 0 }: { today: string; initial?: string; minutes?: number }) {
  const { toast, status } = useShell(), act = useAct();
  const weekend = [comingWeekday(today, 5), comingWeekday(today, 6)];
  const [day, setDay] = useState(initial ?? weekend.find((d) => d > today) ?? today), [opened, setOpened] = useState<number | null>(null), [busy, setBusy] = useState(false);
  const { data, error } = useApi<Options>(`/planner?day=${day}`);
  const { data: range } = useApi<RangeView>(`/range?start=${day}&end=${day}`);
  const tabs = [...new Set([today, ...weekend])].sort();
  const free = data?.windows.map((w, i) => day === today && !i ? tidy(w) : w).filter((w) => w.end - w.start >= 10) ?? [], hidden = (data?.windows.length ?? 0) > 0 && !free.length;
  const blocks: Block[] = [...free.map((w) => ({ ...w, free: true as const })), ...(data?.reserved ?? []).map((task) => ({ start: task.planned_min!, end: task.planned_min! + task.estimate_min!, task })),
    ...(range?.entries ?? []).filter((e) => e.start_min !== null && (e.status === "planned" || e.status === "ongoing") && (day > today || (e.end_min ?? 1440) > (status?.now_min ?? 0))).map((e) => ({ start: e.start_min!, end: e.end_min ?? e.start_min! + 30, title: e.title, category: e.category }))].sort((a, b) => a.start - b.start);
  const best = free.find((w) => minutes && w.end - w.start >= minutes) ?? free.reduce<{ start: number; end: number } | undefined>((a, b) => !a || b.end - b.start > a.end - a.start ? b : a, undefined);
  const open = free.find((w) => w.start === opened) ?? best;
  const missing = data?.candidates.filter((t) => !t.estimate_min) ?? [];
  const book = async (task: Task, start: number, undo: boolean) => {
    const request = { day, start, items: [{ id: task.id, day: undo ? day : task.day, estimate_min: task.estimate_min }] };
    setBusy(true);
    const done = await act(() => api(`/planner${undo ? "?undo=true" : ""}`, "POST", request));
    if (done) toast({ text: undo ? `${task.title} is still on ${shortDay(day)}, with no set time` : `${task.title}: ${weekdayName(day)} at ${clock(start)}`, undo: async () => { await api(`/planner${undo ? "" : "?undo=true"}`, "POST", request); announceChange(); } });
    else announceChange();
    setBusy(false);
  };
  return <section className="plan" aria-label="Free time"><h2>Free time</h2>
    <div className="seg" role="group" aria-label="Day to plan">{tabs.map((d) => <button key={d} aria-pressed={d === day} onClick={() => { setDay(d); setOpened(null); }}>{d === today ? "Today" : weekdayDay(d)}</button>)}
      <label className="pick" data-on={!tabs.includes(day)}>{tabs.includes(day) ? "Other" : dayMonth(day)}<input type="date" aria-label="Planning date" min={today} value={day} onChange={(e) => { if (e.target.validity.valid && e.target.value >= today) { setDay(e.target.value); setOpened(null); } }} /></label></div>
    <Problem text={error} />
    {data && <>
      {minutes > 0 && <p className="dim">Showing what fits in {duration(minutes)}.</p>}
      {blocks.map((b) => <div className="pb" key={`${b.start}${"free" in b}`}><small>{clock(b.start)}</small>
        {"task" in b ? <div className="task"><span>{b.task.title}<small>{duration(b.end - b.start)}</small></span><button className="lk" disabled={busy} onClick={() => book(b.task, b.start, true)}>Remove time</button></div>
          : "title" in b ? <div className={`busy c-${b.category}`}>{b.title}</div>
          : <Free key={`${day}${b.start}`} window={b} open={open?.start === b.start} show={() => setOpened(b.start)} tasks={data.candidates} day={day} limit={minutes} busy={busy} place={(t, at) => book(t, at, false)} />}</div>)}
      {!free.length && <p className="dim">{hidden || day === today ? "No free time left today." : "No free time on this day."}</p>}
      {data.untimed.length > 0 && <p className="dim">Also on this day, with no set time: {data.untimed.join(", ")}.</p>}
      {missing.length > 0 && <details><summary>{count(missing.length, "to-do needs", "to-dos need")} a length before you can place {missing.length === 1 ? "it" : "them"}</summary>{missing.map((t) => <div key={t.id} className="need"><strong>{t.title}</strong><Lengths value={null} change={(estimate_min) => act(() => api(`/tasks/${t.id}`, "PATCH", { estimate_min }))} /></div>)}</details>}
      <p className="dim">Based on your waking hours{status && `, ${clock(status.preferences.waking_start)} to ${clock(status.preferences.waking_end)}`}. Other calendars aren’t included.</p></>}
  </section>;
}

function Free({ window, open, show, tasks, day, limit, busy, place }: { window: { start: number; end: number }; open: boolean; show: () => void; tasks: Task[]; day: string; limit: number; busy: boolean; place: (task: Task, start: number) => void }) {
  const [start, setStart] = useState(window.start);
  const from = start >= window.start && start < window.end ? start : window.start, room = Math.min(window.end - from, limit || 1440), fit = tasks.filter((t) => t.estimate_min && t.estimate_min <= room);
  return <div className="free"><button aria-expanded={open} onClick={show}><span>{duration(window.end - window.start)} free</span>{!open && <small>{fit.length} fit</small>}</button>
    {open && <div className="fit">{fit.map((t) => <button key={t.id} disabled={busy} onClick={() => place(t, from)}><Icon name="plus" size={15} /><span>{t.title}{(t.deadline || (t.day && t.day !== day)) && <small>{[t.deadline && `Due ${dayMonth(t.deadline)}`, t.day && t.day !== day && `Moves from ${dayMonth(t.day)}`].filter(Boolean).join(", ")}</small>}</span><small>{duration(t.estimate_min!)}</small></button>)}
      {!fit.length && <small>No to-dos fit here.</small>}
      {fit.length > 0 && window.end - window.start > 30 && <label><small>Start at</small><input className="time" type="time" aria-label="Start at" value={toInput(from)} min={toInput(window.start)} max={toInput(window.end - 1)} onChange={(e) => setStart(fromInput(e.target.value) ?? window.start)} /></label>}</div>}</div>;
}

export function FreeAnswer({ day, today, minutes }: { day?: string; today: string; minutes: number }) {
  const on = day ?? [comingWeekday(today, 5), comingWeekday(today, 6)].find((d) => d > today) ?? today;
  const { data } = useApi<Options>(`/planner?day=${on}`), total = data?.windows.reduce((n, w) => n + w.end - w.start, 0) ?? 0;
  return <>{data && <p className="ans">{total ? `You have ${hoursText(total)} free` : "You have no free time left"} {on === today ? "today" : `on ${weekdayName(on)}`}.</p>}<div className="narrow"><Planner key={on} today={today} initial={on} minutes={minutes} /></div></>;
}
