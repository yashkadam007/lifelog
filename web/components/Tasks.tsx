"use client";
import Link from "next/link";
import { useState } from "react";
import { announceChange, api, useApi } from "@/lib/api";
import { addDays, comingWeekday, dayMonth, dayName, shortDay } from "@/lib/time";
import type { DayView, Task, TaskList } from "@/lib/types";
import { useShell } from "./Shell";

/** Today, tomorrow, the weekend, any date, or no day at all. */
export function DayChoice({ value, today, change }: { value: string | null; today: string; change: (day: string | null) => void }) {
  const quick = [...new Map([[today, "Today"], [addDays(today, 1), "Tomorrow"], [comingWeekday(today, 5), "Saturday"], [comingWeekday(today, 6), "Sunday"]].reverse() as [string, string][])].sort(([a], [b]) => a < b ? -1 : 1);
  const other = value !== null && !quick.some(([day]) => day === value);
  return <div className="row">
    {quick.map(([day, name]) => <button type="button" className="chip small" key={day} aria-pressed={value === day} onClick={() => change(day)}>{name}</button>)}
    <label className="chip small pick" data-on={other}>{other ? dayMonth(value) : "Pick a date"}<input type="date" aria-label="Pick a day" value={value ?? ""} onChange={(e) => e.target.value && change(e.target.value)} /></label>
    <button type="button" className="chip small" aria-pressed={value === null} onClick={() => change(null)}>No day</button>
  </div>;
}

export function TaskRow({ task, today, showDay = true }: { task: Task; today: string; showDay?: boolean }) {
  const { toast } = useShell();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [note, setNote] = useState(task.note);
  const late = !!task.day && task.day < today && !task.done_day;
  const act = async (work: () => Promise<unknown>) => { try { await work(); announceChange(); return true; } catch (e) { toast({ text: (e as Error).message }); return false; } };
  const patch = (body: Partial<Task>) => act(() => api(`/tasks/${task.id}`, "PATCH", body));
  const tick = async () => {
    if (task.done_day) { await act(() => api(`/tasks/${task.id}/reopen`, "POST")); return; }
    if (await act(() => api(`/tasks/${task.id}/done`, "POST"))) toast({ text: `Done: ${task.title}. Added to today’s log.`, undo: async () => { await api(`/tasks/${task.id}/reopen`, "POST"); announceChange(); } });
  };
  const remove = async () => {
    if (await act(() => api(`/tasks/${task.id}`, "DELETE"))) toast({ text: `Deleted ${task.title}`, undo: async () => { await api("/tasks", "POST", [{ title: task.title, note: task.note, day: task.day }]); announceChange(); } });
  };
  return <div className={`task ${task.done_day ? "done" : ""}`}>
    <button className="tick" role="checkbox" aria-checked={!!task.done_day} aria-label={task.done_day ? `Not done: ${task.title}` : `Done: ${task.title}`} onClick={tick} />
    {task.done_day ? <Link className="what" href={task.entry_id ? `/entry/?id=${task.entry_id}` : `/?day=${task.done_day}`}><span>{task.title}</span><small>{shortDay(task.done_day)}</small></Link>
      : <button className="what" aria-expanded={open} onClick={() => setOpen(!open)}><span>{task.title}</span>
        <small className={late ? "bad" : ""}>{late ? `from ${shortDay(task.day!)}` : showDay ? (task.day ? `${dayName(task.day, today)}, ${dayMonth(task.day)}` : "Set a day") : task.note.split("\n")[0]}</small></button>}
    {open && !task.done_day && <div className="task-edit">
      <DayChoice value={task.day} today={today} change={async (day) => { if (await patch({ day })) { setOpen(false); toast({ text: day ? `${task.title}: ${dayName(day, today)}, ${dayMonth(day)}` : `${task.title} is back on the list`, undo: async () => { await patch({ day: task.day }); } }); } }} />
      <input aria-label="To-do" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} onBlur={() => title.trim() ? title !== task.title && patch({ title }) : setTitle(task.title)} />
      <textarea aria-label="Note" rows={2} maxLength={2000} value={note} placeholder="Note" onChange={(e) => setNote(e.target.value)} onBlur={() => note !== task.note && patch({ note })} />
      <button className="link danger" onClick={remove}>Delete</button>
    </div>}
  </div>;
}

/** What is set for a day, with a way to pull something in from the list. */
export function DayTasks({ view }: { view: DayView }) {
  const { toast } = useShell();
  const { data } = useApi<TaskList>(view.day >= view.today ? "/tasks" : null);
  const waiting = data?.open.filter((t) => !t.day) ?? [];
  if (!view.tasks.length && !waiting.length) return null;
  return <section className="panel tasks"><h2>To do{view.day === view.today ? "" : ` on ${dayName(view.day, view.today)}`}</h2>
    {view.tasks.map((t) => <TaskRow key={t.id} task={t} today={view.today} showDay={false} />)}
    {waiting.length > 0 && <select aria-label="Add from your list" value="" onChange={async (e) => { try { await api(`/tasks/${e.target.value}`, "PATCH", { day: view.day }); announceChange(); } catch (x) { toast({ text: (x as Error).message }); } }}>
      <option value="">+ Add from your list ({waiting.length})</option>{waiting.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>}
  </section>;
}
