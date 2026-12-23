"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { announceChange, api, useApi } from "@/lib/api";
import { useSwipe } from "@/lib/swipe";
import { addDays, awayText, clock, comingWeekday, dayMonth, dayName, daysBetween, duration, fromInput, nextMonth, shortDay, toInput, weekdayName } from "@/lib/time";
import type { DayView, Repeat, Suggestion, Task, TaskList, Todo } from "@/lib/types";
import { Icon } from "./Icon";
import { useShell } from "./Shell";
import { Adder, count, useAct } from "./Views";

/** Today, tomorrow, the weekend, any date, or no day at all. */
export function DayChoice({ value, today, change }: { value: string | null; today: string; change: (day: string | null) => void }) {
  const quick = [
    ...new Map(
      [
        [today, "Today"],
        [addDays(today, 1), "Tomorrow"],
        [comingWeekday(today, 5), "Saturday"],
        [comingWeekday(today, 6), "Sunday"],
      ].reverse() as [string, string][],
    ),
  ].sort(([a], [b]) => (a < b ? -1 : 1));
  const other = value !== null && !quick.some(([day]) => day === value);
  return (
    <div className="wrap">
      {quick.map(([day, name]) => (
        <button type="button" className="chip" key={day} aria-pressed={value === day} onClick={() => change(day)}>
          {name}
        </button>
      ))}
      <label className="chip pick" data-on={other}>
        {other ? dayMonth(value) : "Pick a date"}
        <input type="date" aria-label="Pick a day" value={value ?? ""} onChange={(e) => e.target.value && change(e.target.value)} />
      </label>
      <button type="button" className="chip" aria-pressed={value === null} onClick={() => change(null)}>
        No day
      </button>
    </div>
  );
}

export function ScheduleFields({ value, today, change, only }: { value: Todo; today: string; change: (v: Partial<Todo>) => void; only?: "deadline" | "remind" | "repeat" }) {
  const rule = value.repeat;
  return (
    <div className="schedule">
      {(!only || only === "deadline") && (<><label className="field">
        <span>Deadline</span>
        <input type="date" value={value.deadline ?? ""} onChange={(e) => change({ deadline: e.target.value || null })} />
      </label></>)}
      {(!only || only === "remind") && (<><div className="field">
        <span>Remind</span>
        <input
          aria-label="Reminder day"
          type="date"
          value={value.reminder_day ?? ""}
          onChange={(e) =>
            change({ reminder_day: e.target.value || null, reminder_min: e.target.value ? (value.reminder_min ?? 540) : null })
          }
        />
        <input
          aria-label="Reminder time"
          type="time"
          value={toInput(value.reminder_min ?? null)}
          onChange={(e) =>
            change({
              reminder_min: fromInput(e.target.value),
              reminder_day: e.target.value ? (value.reminder_day ?? value.day ?? today) : null,
            })
          }
        />
      </div>
      <small>{value.reminder_day ? "In-app reminder only. No push notification scheduled." : "No reminder scheduled."}</small></>)}
      {(!only || only === "repeat") && (<><label className="field">
        <span>Repeat</span>
        <select
          value={rule?.basis ?? ""}
          onChange={(e) =>
            change({
              repeat: e.target.value
                ? { unit: rule?.unit ?? "week", every: rule?.every ?? 1, basis: e.target.value as Repeat["basis"] }
                : null,
              ...(e.target.value === "scheduled" && !value.day ? { day: today } : {}),
            })
          }
        >
          <option value="">Never</option>
          <option value="scheduled">On a schedule</option>
          <option value="completed">After completion</option>
        </select>
      </label>
      {rule && (
        <div className="field">
          <span>Every</span>
          <input
            aria-label="Repeat interval"
            type="number"
            min={1}
            max={365}
            value={rule.every}
            onChange={(e) => change({ repeat: { ...rule, every: Number(e.target.value) } })}
          />
          <select
            aria-label="Repeat unit"
            value={rule.unit}
            onChange={(e) => change({ repeat: { ...rule, unit: e.target.value as Repeat["unit"] } })}
          >
            {["day", "week", "month", "year"].map((unit) => (
              <option key={unit} value={unit}>
                {unit}
                {rule.every !== 1 ? "s" : ""}
              </option>
            ))}
          </select>
        </div>
      )}</>)}
    </div>
  );
}

const every = ({ every: n, unit, basis }: Repeat) => `${n === 1 ? `every ${unit}` : `every ${n} ${unit}s`}${basis === "completed" ? " after you do it" : ""}`;

/** Tick something off in one go, with a way to say it was yesterday. Returns false when something else has to happen first. */
function useTick(task: Task, today: string) {
  const { toast } = useShell(), act = useAct();
  const left = task.subtasks.filter((s) => !s.done).length;
  const why = left ? `${count(left, "step")} left on ${task.title}` : task.waiting_for.length ? `${task.title} waits for ${task.waiting_for.join(", ")}` : "";
  const reopen = () => act(() => api(`/tasks/${task.id}/reopen`, "POST"));
  const finish = async (day: string) => {
    if (!(await act(() => api(`/tasks/${task.id}/done`, "POST", { day })))) return;
    toast({ text: `Done ${awayText(day, today)}: ${task.title}`, undo: reopen, also: day === today ? ["It was yesterday", async () => { if (await reopen()) await finish(addDays(today, -1)); }] : undefined });
  };
  return { finish, toggle: () => { if (task.done_day) void reopen(); else if (why) { toast({ text: why }); return false; } else void finish(today); return true; } };
}

function Tick({ task, toggle }: { task: Task; toggle: () => void }) {
  return <button className="tick" role="checkbox" aria-checked={!!task.done_day} aria-label={`${task.done_day ? "Not done" : "Done"}: ${task.title}`} onClick={toggle}><Icon name="check" size={14} /></button>;
}

/** A to-do beside something else: tick it here, change it on its own page. */
export function TickRow({ task, today, on }: { task: Task; today: string; on: string }) {
  const { toggle } = useTick(task, today), router = useRouter(), late = !!task.day && task.day < today;
  const when = late ? `From ${weekdayOr(task.day!, today)}` : task.planned_min !== null ? clock(task.planned_min) : task.day && task.day !== on ? weekdayOr(task.day, today) : task.deadline ? `Due ${dayMonth(task.deadline)}` : "";
  return <li><Tick task={task} toggle={() => { if (!toggle()) router.push(`/todo/?open=${task.id}`); }} /><Link href={`/todo/?open=${task.id}`}>{task.title}{when && <small className={late ? "late" : ""}>{when}</small>}</Link></li>;
}
const weekdayOr = (day: string, today: string) => Math.abs(daysBetween(day, today)) < 7 ? (day === today ? "Today" : weekdayName(day)) : dayMonth(day);

export function Reminders({ data }: { data: TaskList }) {
  const { toast, status } = useShell(), act = useAct(), { today } = data;
  useEffect(() => {
    // Refresh only when a reminder comes due. Polling would keep the passcode session alive.
    const next = data.open.filter((t) => t.reminder_day && !data.due.some((d) => d.id === t.id)).map((t) => daysBetween(today, t.reminder_day!) * 1440 + t.reminder_min!);
    if (!next.length || !status) return;
    const timer = setTimeout(announceChange, Math.min(1440, Math.max(1, Math.min(...next) - status.now_min)) * 60000);
    return () => clearTimeout(timer);
  }, [data, status, today]);
  if (!data.due.length) return null;
  const move = (task: Task, day: string) => act(async () => {
    await api(`/tasks/${task.id}`, "PATCH", { reminder_day: day });
    toast({ text: `Reminder moved to ${shortDay(day)}`, undo: () => act(() => api(`/tasks/${task.id}`, "PATCH", { reminder_day: task.reminder_day })) });
  });
  return <section className="due"><h2>Reminders due</h2><ul className="todo">{data.due.map((task) => <div key={task.id}><TickRow task={task} today={today} on={today} />
    <div className="wrap"><small>Remind me</small>{([["Tomorrow", addDays(today, 1)], ["Weekend", comingWeekday(addDays(today, 1), 5)], ["Next month", nextMonth(today)]] as const).map(([label, day]) => <button className="chip" key={label} onClick={() => move(task, day)}>{label}</button>)}</div></div>)}</ul></section>;
}

const LENGTHS = [15, 30, 45, 60, 90, 120];
export function Lengths({ value, change }: { value: number | null; change: (minutes: number | null) => void }) {
  const [other, setOther] = useState(value !== null && !LENGTHS.includes(value));
  return <div className="wrap">{LENGTHS.map((m) => <button type="button" className="chip" key={m} aria-pressed={value === m} onClick={() => { setOther(false); change(value === m ? null : m); }}>{duration(m)}</button>)}
    {other ? <label className="minutes"><input key={value} aria-label="Estimate in minutes" type="number" inputMode="numeric" min={1} max={1440} defaultValue={value ?? ""} autoFocus={value === null} onBlur={(e) => { const n = Number(e.target.value); if (e.target.validity.valid && (n || null) !== value) change(n || null); }} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} /> min</label>
      : <button type="button" className="chip off" onClick={() => setOther(true)}>Other</button>}</div>;
}

type Part = "deadline" | "remind" | "repeat" | "category" | "needs" | "note" | "steps";
function TaskEdit({ task, today, patch, finish, close }: { task: Task; today: string; patch: (changes: Partial<Task>) => Promise<boolean>; finish: (day: string) => void; close: () => void }) {
  const { toast, status, kind } = useShell(), act = useAct();
  const { data } = useApi<TaskList>("/tasks");
  const [part, setPart] = useState<Part | null>(null);
  const [title, setTitle] = useState(task.title), [note, setNote] = useState(task.note), [step, setStep] = useState("");
  const [schedule, setSchedule] = useState<Todo>(task);
  const pick = (next: Part) => { setSchedule(task); setPart(part === next ? null : next); };
  const others = [...(data?.open ?? []), ...(data?.done ?? [])], needed = others.filter((t) => task.needs.includes(t.id));
  const chips: [Part, string, string | null][] = [
    ["deadline", "Deadline", task.deadline ? dayMonth(task.deadline) : null], ["remind", "Reminder", task.reminder_day ? `${dayMonth(task.reminder_day)}, ${clock(task.reminder_min!)}` : null],
    ["repeat", "Repeat", task.repeat ? every(task.repeat) : null], ["category", "Category", task.category ? kind(task.category) : null], ["needs", "Waits for", needed.map((t) => t.title).join(", ") || null], ["note", "Note", task.note.split("\n")[0] || null],
    ...(task.subtasks.length ? [] : [["steps", "Steps", null] as [Part, string, null]]),
  ];
  // Someday means no dates at all, so moving there drops them. Undo brings them back.
  const dates = [task.deadline && "deadline", task.reminder_day && "reminder", task.repeat && "repeat"].filter(Boolean).join(" and ");
  const move = async (changes: Partial<Task>, text: string) => {
    if (!(await patch(changes))) return;
    close();
    const { day, someday, deadline, reminder_day, reminder_min, repeat } = task;
    toast({ text, undo: () => patch({ day, someday, deadline, reminder_day, reminder_min, repeat }) });
  };
  const remove = async () => {
    if (await act(() => api(`/tasks/${task.id}`, "DELETE"))) toast({ text: `Deleted ${task.title}`, undo: () => act(() => api("/tasks", "POST", [task])) });
  };
  const addStep = async () => { if (step.trim() && await patch({ subtasks: [...task.subtasks, { title: step.trim(), done: false }] })) setStep(""); };
  return <div className="edit">
    <input className="box" aria-label="To-do" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} onBlur={() => title.trim() ? title !== task.title && patch({ title }) : setTitle(task.title)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
    <div><small>Day</small><div className="wrap">{!task.someday && <DayChoice value={task.day} today={today} change={(day) => move({ day }, day ? `${task.title}: ${dayName(day, today)}, ${dayMonth(day)}` : `${task.title} has no day now`)} />}
      <button className="chip" aria-pressed={task.someday} onClick={() => move(task.someday ? { someday: false } : { someday: true, day: null, deadline: null, reminder_day: null, reminder_min: null, repeat: null }, task.someday ? "Back on your list" : `Moved to Someday${dates ? `, without its ${dates}` : ""}`)}>{task.someday ? "Back to my list" : "Someday"}</button></div></div>
    <div><small>How long</small><Lengths value={task.estimate_min} change={(estimate_min) => patch({ estimate_min })} />{task.planned_min !== null && <small>Changing the length or the day frees its time slot.</small>}</div>
    {(task.subtasks.length > 0 || part === "steps") && <div><small>Steps</small>{task.subtasks.map((s, i) => <div className="step" key={i}><label><input type="checkbox" checked={s.done} onChange={() => patch({ subtasks: task.subtasks.map((v, j) => i === j ? { ...v, done: !v.done } : v) })} />{s.title}</label><button className="lk" aria-label={`Remove ${s.title}`} onClick={() => patch({ subtasks: task.subtasks.filter((_, j) => i !== j) })}><Icon name="close" size={13} /></button></div>)}
      <div className="wrap"><input className="box" aria-label="New step" placeholder="Next step" value={step} maxLength={160} onChange={(e) => setStep(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void addStep(); } }} /><button className="btn" disabled={!step.trim()} onClick={addStep}>Add step</button></div></div>}
    <div className="wrap">{chips.map(([key, name, value]) => value ? <button key={key} className="chip set" aria-expanded={part === key} onClick={() => pick(key)}><span>{name}: {value}</span></button> : <Adder key={key} onClick={() => pick(key)}>{name}</Adder>)}</div>
    {(part === "deadline" || part === "remind" || part === "repeat") && <div className="part"><ScheduleFields only={part} today={today} value={schedule} change={(next) => setSchedule({ ...schedule, ...next })} />
      <button className="btn" onClick={async () => { const { deadline, day, reminder_day, reminder_min, repeat } = schedule; if (await patch({ deadline, day, reminder_day, reminder_min, repeat })) setPart(null); }}>Save {part === "remind" ? "reminder" : part}</button>{schedule.day !== task.day && <small> Starts {shortDay(schedule.day!)}.</small>}</div>}
    {part === "category" && <div className="wrap">{[{ key: "", name: "None" }, ...(status?.categories ?? [])].map((c) => <button key={c.key} className="chip" aria-pressed={(task.category ?? "") === c.key} onClick={async () => { if (await patch({ category: c.key || null })) setPart(null); }}>{c.name}</button>)}</div>}
    {part === "needs" && <div className="wrap">{needed.map((t) => <button key={t.id} className="chip set" aria-label={`Stop waiting for ${t.title}`} onClick={() => patch({ needs: task.needs.filter((n) => n !== t.id) })}><span>{t.title}{t.done_day ? " ✓" : ""}</span><Icon name="close" size={12} /></button>)}
      <select className="box" aria-label="Waits for" value="" onChange={(e) => e.target.value && patch({ needs: [...task.needs, e.target.value] })}><option value="">Choose a to-do</option>{data?.open.filter((t) => t.id !== task.id && !task.needs.includes(t.id) && !t.someday).map((t) => <option key={t.id} value={t.id}>{t.title}{t.day ? ` · ${shortDay(t.day)}` : ""}</option>)}</select></div>}
    {part === "note" && <textarea className="box" aria-label="Note" rows={3} maxLength={2000} value={note} placeholder="Anything to remember" onChange={(e) => setNote(e.target.value)} onBlur={() => note !== task.note && patch({ note })} />}
    <div className="wrap ends">{!task.someday && !task.waiting_for.length && task.subtasks.every((s) => s.done) && <label className="chip pick">Done on another day<input type="date" max={today} aria-label="Completion date" value="" onChange={(e) => e.target.validity.valid && e.target.value && e.target.value <= today && finish(e.target.value)} /></label>}
      <button className="lk bad" onClick={remove}>Delete</button></div>
  </div>;
}

export function TaskRow({ task, today, opened = false }: { task: Task; today: string; opened?: boolean }) {
  const { toast } = useShell(), act = useAct(), { finish, toggle } = useTick(task, today);
  const [open, setOpen] = useState(opened), row = useRef<HTMLLIElement>(null);
  useEffect(() => { if (opened) { setOpen(true); row.current?.scrollIntoView({ block: "center" }); } }, [opened]);
  const tick = () => { if (!toggle()) setOpen(true); };
  const swipe = useSwipe(() => setOpen(true), tick);
  const patch = (changes: Partial<Task>) => act(() => api(`/tasks/${task.id}`, "PATCH", changes));
  if (task.done_day) return <li className="tk done"><Tick task={task} toggle={tick} /><Link href={task.entry_id ? `/entry/?id=${task.entry_id}` : `/?day=${task.done_day}`}><strong>{task.title}</strong></Link><small>{dayMonth(task.done_day)}, {awayText(task.done_day, today)}</small></li>;
  const late = !!task.day && task.day < today, steps = task.subtasks.length;
  const meta = [task.planned_min !== null && clock(task.planned_min), task.estimate_min && duration(task.estimate_min), steps > 0 && `${task.subtasks.filter((s) => s.done).length} of ${steps} steps`,
    task.reminder_day && `Reminder ${dayMonth(task.reminder_day)}, ${clock(task.reminder_min!)}`, task.repeat && every(task.repeat), task.waiting_for.length > 0 && `Waits for ${task.waiting_for.join(", ")}`, task.note.split("\n")[0]].filter(Boolean).join(" · ");
  const quick = [...new Map([[comingWeekday(today, 6), "Sun"], [comingWeekday(today, 5), "Sat"], [today, "Today"]] as [string, string][])].reverse();
  const set = async (day: string) => { if (await patch({ day })) toast({ text: `${task.title}: ${dayName(day, today)}, ${dayMonth(day)}`, undo: () => patch({ day: task.day }) }); };
  return <li className="tk" ref={row} {...swipe}><Tick task={task} toggle={tick} />
    <button className="what" aria-expanded={open} onClick={() => setOpen(!open)}><strong>{task.title}</strong>{task.deadline && <small className={task.deadline < today ? "late" : ""}>Due by {dayMonth(task.deadline)}</small>}{meta && <small>{meta}</small>}</button>
    {task.day ? <small className={late ? "late" : ""}>{late ? `From ${weekdayOr(task.day, today)}` : task.day === today ? "" : weekdayOr(task.day, today)}</small>
      : !task.someday && !open && <span className="quick">{quick.map(([day, name]) => <button className="chip" key={day} aria-label={`${name}: ${task.title}`} onClick={() => set(day)}>{name}</button>)}</span>}
    {open && <TaskEdit task={task} today={today} patch={patch} finish={finish} close={() => setOpen(false)} />}</li>;
}

/** What quick add reads a sentence as when it is certainly a to-do, so "change bike oil on Sunday" gets its day. */
export const asTodo = (text: string) => `to do: ${text.trim().replace(/^to-?\s?do\s*:?\s+/i, "")}`.slice(0, 600);

/** Type a to-do and press Enter. It goes on `day` unless the words name another one. */
export function AddTask({ day, placeholder }: { day?: string; placeholder: string }) {
  const { toast } = useShell(), [text, setText] = useState(""), [busy, setBusy] = useState(false);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const { draft } = await api<Suggestion>("/drafts", "POST", { text: asTodo(text) });
      const tasks = (draft.tasks.length ? draft.tasks : [{ title: text.trim(), day: null }]).map((t) => ({ ...t, day: t.day ?? day ?? null }));
      await api("/tasks", "POST", tasks);
      setText("");
      announceChange();
      const other = tasks.find((t) => day && t.day !== day);
      if (other) toast({ text: `${other.title} is on your list for ${shortDay(other.day!)}` });
    } catch (x) { toast({ text: (x as Error).message }); }
    setBusy(false);
  };
  return <form className="addbar" onSubmit={add}><input aria-label="New to-do" value={text} maxLength={160} enterKeyHint="done" placeholder={placeholder} onChange={(e) => setText(e.target.value)} /><button className="btn solid" disabled={!text.trim() || busy}>Add</button></form>;
}

/** What is set for a day, with ways to add something new or pull it in from the list. */
export function DayTasks({ view }: { view: DayView }) {
  const act = useAct(), today = view.day === view.today, ahead = view.day >= view.today;
  const { data } = useApi<TaskList>(ahead ? "/tasks" : null);
  const visible = (t: Task) => !today || !data?.due.some((d) => d.id === t.id);
  const active = [...new Map([...view.tasks, ...(today ? view.overdue : [])].map((t) => [t.id, t])).values()].filter(visible);
  const waiting = data?.open.filter((t) => !t.day && !t.someday && !t.waiting_for.length && visible(t) && !active.some((a) => a.id === t.id)) ?? [];
  return <>{today && data && <Reminders data={data} />}
    {(active.length > 0 || ahead) && <section className="day-todo"><h2>To do</h2>{active.length > 0 && <ul className="todo">{active.map((t) => <TickRow key={t.id} task={t} today={view.today} on={view.day} />)}</ul>}
      {ahead && <AddTask key={view.day} day={view.day} placeholder={today ? "Something to do today" : "Something to do"} />}
      {waiting.length > 0 && <select className="box" aria-label="Add from your list" value="" onChange={(e) => act(() => api(`/tasks/${e.target.value}`, "PATCH", { day: view.day }))}><option value="">Add from your list ({waiting.length})</option>{waiting.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>}
      <Link className="lk" href="/todo/">All to-dos</Link></section>}</>;
}
