"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { announceChange, api, useApi } from "@/lib/api";
import { addDays, comingWeekday, dayMonth, dayName, shortDay, toInput, fromInput, clock, nextMonth, daysBetween } from "@/lib/time";
import type { DayView, Task, TaskList, Todo, Repeat } from "@/lib/types";
import { useShell } from "./Shell";
import { useSwipe } from "@/lib/swipe";
import { duration } from "@/lib/time";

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
    <div className="row">
      {quick.map(([day, name]) => (
        <button type="button" className="chip small" key={day} aria-pressed={value === day} onClick={() => change(day)}>
          {name}
        </button>
      ))}
      <label className="chip small pick" data-on={other}>
        {other ? dayMonth(value) : "Pick a date"}
        <input type="date" aria-label="Pick a day" value={value ?? ""} onChange={(e) => e.target.value && change(e.target.value)} />
      </label>
      <button type="button" className="chip small" aria-pressed={value === null} onClick={() => change(null)}>
        No day
      </button>
    </div>
  );
}

export function ScheduleFields({ value, today, change }: { value: Todo; today: string; change: (v: Partial<Todo>) => void }) {
  const rule = value.repeat;
  return (
    <div className="schedule">
      <label className="field">
        <span>Deadline</span>
        <input type="date" value={value.deadline ?? ""} onChange={(e) => change({ deadline: e.target.value || null })} />
      </label>
      <div className="field">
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
      <small>{value.reminder_day ? "In-app reminder only. No push notification scheduled." : "No reminder scheduled."}</small>
      <label className="field">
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
      )}
    </div>
  );
}

export function Reminders({ data }: { data: TaskList }) {
  const { toast, status } = useShell();
  const { today } = data;
  useEffect(() => {
    // Refresh only when a reminder comes due. Polling would keep the passcode session alive.
    const next = data.open
      .filter((t) => t.reminder_day && !data.due.some((d) => d.id === t.id))
      .map((t) => daysBetween(today, t.reminder_day!) * 1440 + t.reminder_min!);
    if (!next.length || !status) return;
    const timer = setTimeout(announceChange, Math.min(1440, Math.max(1, Math.min(...next) - status.now_min)) * 60000);
    return () => clearTimeout(timer);
  }, [data, status, today]);
  if (!data.due.length) return null;
  return (
    <section className="panel review">
      <h2>Reminders due</h2>
      <small>In Lifelog only. Push is off.</small>
      {data.due.map((task) => (
        <div key={task.id}>
          <TaskRow task={task} today={today} />
          <div className="row">
            <small>Snooze</small>
            {(
              [
                ["Tomorrow", addDays(today, 1)],
                ["Weekend", comingWeekday(addDays(today, 1), 5)],
                ["Next month", nextMonth(today)],
              ] as const
            ).map(([label, day]) => (
              <button
                className="chip small"
                key={label}
                onClick={async () => {
                  const patch = async (on: string) => {
                    await api(`/tasks/${task.id}`, "PATCH", { reminder_day: on });
                    announceChange();
                  };
                  try {
                    await patch(day);
                    toast({ text: `Reminder moved to ${shortDay(day)}`, undo: () => patch(task.reminder_day!) });
                  } catch (e) {
                    toast({ text: (e as Error).message });
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

function TaskDetails({ task, save }: { task: Task; save: (changes: Partial<Task>) => Promise<boolean> }) {
  const { status } = useShell();
  const { data } = useApi<TaskList>("/tasks");
  const [estimate, setEstimate] = useState(task.estimate_min?.toString() ?? "");
  const [category, setCategory] = useState(task.category ?? "");
  const [needs, setNeeds] = useState(task.needs);
  const [steps, setSteps] = useState(task.subtasks);
  const [title, setTitle] = useState("");
  const selected = [...(data?.open ?? []), ...(data?.done ?? [])].filter((t) => needs.includes(t.id));
  const extra = title.trim() ? { title: title.trim(), done: false } : null;
  return (
    <div className="stack task-details">
      <label>
        Estimate in minutes <input type="number" min={1} max={1440} value={estimate} onChange={(e) => setEstimate(e.target.value)} />
      </label>
      <label>
        Task category{" "}
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Uncategorised</option>
          {status?.categories.map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {task.planned_min !== null && <small>Changing the estimate or day releases this time slot.</small>}
      <div>
        <b>Subtasks</b>
        {steps.map((s, i) => (
          <div className="row" key={i}>
            <label>
              <input
                type="checkbox"
                checked={s.done}
                onChange={() => setSteps(steps.map((v, j) => (i === j ? { ...v, done: !v.done } : v)))}
              />{" "}
              {s.title}
            </label>
            <button className="link" aria-label={`Remove ${s.title}`} onClick={() => setSteps(steps.filter((_, j) => i !== j))}>
              Remove
            </button>
          </div>
        ))}
        <div className="row">
          <input
            placeholder="New subtask"
            aria-label="New subtask"
            value={title}
            maxLength={160}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button
            className="link"
            disabled={!extra}
            onClick={() => {
              if (extra) setSteps([...steps, extra]);
              setTitle("");
            }}
          >
            Add step
          </button>
        </div>
      </div>
      <div>
        <label>
          Depends on{" "}
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) setNeeds([...needs, e.target.value]);
            }}
          >
            <option value="">Choose a to-do</option>
            {data?.open
              .filter((t) => t.id !== task.id && !needs.includes(t.id) && !t.someday)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                  {t.day ? ` · ${shortDay(t.day)}` : ""}
                </option>
              ))}
          </select>
        </label>
        {selected.map((t) => (
          <div key={t.id} className="row">
            {t.title} {t.done_day ? "✓" : ""}
            <button className="link" onClick={() => setNeeds(needs.filter((id) => id !== t.id))}>
              Unlink
            </button>
          </div>
        ))}
      </div>
      <button
        className="button"
        onClick={async () => {
          const subtasks = extra ? [...steps, extra] : steps;
          if (await save({ estimate_min: estimate ? Number(estimate) : null, category: category || null, needs, subtasks })) {
            setTitle("");
            setSteps(subtasks);
          }
        }}
      >
        Save task details
      </button>
    </div>
  );
}

export function TaskRow({ task, today, showDay = true }: { task: Task; today: string; showDay?: boolean }) {
  const { toast, kind } = useShell();
  const [open, setOpen] = useState(false);
  const [complete, setComplete] = useState(false);
  const [date, setDate] = useState(today);
  const [schedule, setSchedule] = useState<Todo>(task);
  const [title, setTitle] = useState(task.title);
  const [note, setNote] = useState(task.note);
  const remaining = task.subtasks.filter((s) => !s.done).length;
  const blocked = !!(task.waiting_for.length || remaining || task.someday);
  const toggle = () => {
    setComplete(false);
    setOpen(true);
    setSchedule(task);
  };
  const swipe = useSwipe(toggle, () => {
    if (blocked) toggle();
    else {
      setComplete(true);
      setOpen(false);
    }
  });
  const late = !!task.day && task.day < today && !task.done_day;
  const act = async (work: () => Promise<unknown>) => {
    try {
      await work();
      announceChange();
      return true;
    } catch (e) {
      toast({ text: (e as Error).message });
      return false;
    }
  };
  const patch = (body: Partial<Task>) => act(() => api(`/tasks/${task.id}`, "PATCH", body));
  const tick = async (day: string) => {
    if (task.done_day) {
      await act(() => api(`/tasks/${task.id}/reopen`, "POST"));
      return;
    }
    if (await act(() => api(`/tasks/${task.id}/done`, "POST", { day })))
      toast({
        text: `Done: ${task.title} · ${shortDay(day)}`,
        undo: async () => {
          await api(`/tasks/${task.id}/reopen`, "POST");
          announceChange();
        },
      });
  };
  const remove = async () => {
    if (await act(() => api(`/tasks/${task.id}`, "DELETE")))
      toast({
        text: `Deleted ${task.title}`,
        undo: async () => {
          await api("/tasks", "POST", [task]);
          announceChange();
        },
      });
  };
  return (
    <div className={`task ${task.done_day ? "done" : ""}`} {...(!task.done_day ? swipe : {})}>
      <button
        className="tick"
        role="checkbox"
        aria-checked={!!task.done_day}
        aria-label={task.done_day ? `Not done: ${task.title}` : `Done: ${task.title}`}
        onClick={() => (task.done_day ? tick(today) : blocked ? toggle() : setComplete(!complete))}
      />
      {task.done_day ? (
        <Link className="what" href={task.entry_id ? `/entry/?id=${task.entry_id}` : `/?day=${task.done_day}`}>
          <span>{task.title}</span>
          <small>{shortDay(task.done_day)}</small>
        </Link>
      ) : (
        <button
          className="what"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            setSchedule(task);
          }}
        >
          <span>{task.title}</span>
          {(task.category || task.estimate_min || task.subtasks.length > 0) && (
            <small>
              {[
                task.planned_min !== null && clock(task.planned_min),
                task.estimate_min && duration(task.estimate_min),
                task.category && kind(task.category),
                task.subtasks.length > 0 && `${task.subtasks.length - remaining}/${task.subtasks.length} steps`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          )}
          {!!task.waiting_for.length && <small>Waiting for {task.waiting_for.join(", ")}</small>}
          <small className={late ? "bad" : ""}>
            {late
              ? `from ${shortDay(task.day!)}`
              : showDay
                ? task.day
                  ? `${dayName(task.day, today)}, ${dayMonth(task.day)}`
                  : task.someday
                    ? "Someday"
                    : "Set a day"
                : task.note.split("\n")[0]}
          </small>
          {task.deadline && <small className={task.deadline < today ? "bad" : ""}>Deadline {shortDay(task.deadline)}</small>}
          {task.reminder_day && (
            <small>
              In app · {shortDay(task.reminder_day)} at {clock(task.reminder_min!)}
            </small>
          )}
          {task.repeat && (
            <small>
              Every {task.repeat.every} {task.repeat.unit}
              {task.repeat.every === 1 ? "" : "s"}
              {task.repeat.basis === "completed" ? " after completion" : ""}
            </small>
          )}
        </button>
      )}
      {complete && !task.done_day && !blocked && (
        <div className="task-edit">
          <div className="row">
            <button className="chip" onClick={() => tick(today)}>
              Done today
            </button>
            <button className="chip" onClick={() => tick(addDays(today, -1))}>
              Done yesterday
            </button>
            <input type="date" max={today} aria-label="Completion date" value={date} onChange={(e) => setDate(e.target.value)} />
            <button className="link" disabled={!date || date > today} onClick={() => tick(date)}>
              Done on this date
            </button>
          </div>
        </div>
      )}
      {open && !task.done_day && (
        <div className="task-edit">
          <button
            className="link"
            onClick={async () => {
              if (await patch({ someday: !task.someday, day: null })) {
                setOpen(false);
                toast({ text: task.someday ? "Moved to undated tasks" : "Moved to Someday" });
              }
            }}
          >
            {task.someday ? "Move to active tasks" : "Move to Someday"}
          </button>
          {!task.someday && (
            <DayChoice
              value={task.day}
              today={today}
              change={async (day) => {
                if (await patch({ day })) {
                  setOpen(false);
                  toast({
                    text: day ? `${task.title}: ${dayName(day, today)}, ${dayMonth(day)}` : `${task.title} is back on the list`,
                    undo: async () => {
                      await patch({ day: task.day });
                    },
                  });
                }
              }}
            />
          )}
          <input
            aria-label="To-do"
            value={title}
            maxLength={160}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => (title.trim() ? title !== task.title && patch({ title }) : setTitle(task.title))}
          />
          <textarea
            aria-label="Note"
            rows={2}
            maxLength={2000}
            value={note}
            placeholder="Note"
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => note !== task.note && patch({ note })}
          />
          <TaskDetails
            task={task}
            save={async (changes) => {
              if (!(await patch(changes))) return false;
              toast({ text: "Saved task details" });
              return true;
            }}
          />
          {!task.someday && (
            <>
              <ScheduleFields today={today} value={schedule} change={(changes) => setSchedule({ ...schedule, ...changes })} />
              {schedule.day !== task.day && <small>First planned day: {schedule.day}</small>}
              <button
                className="link"
                onClick={async () => {
                  const { deadline, day, reminder_day, reminder_min, repeat } = schedule;
                  if (await patch({ deadline, day, reminder_day, reminder_min, repeat })) setOpen(false);
                }}
              >
                Save schedule
              </button>
            </>
          )}
          <button className="link danger" onClick={remove}>
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

/** What is set for a day, with a way to pull something in from the list. */
export function DayTasks({ view }: { view: DayView }) {
  const { toast } = useShell();
  const { data } = useApi<TaskList>(view.day >= view.today ? "/tasks" : null);
  const waiting = data?.open.filter((t) => !t.day && !t.someday && !t.waiting_for.length) ?? [];
  const today = view.day === view.today;
  const visible = (t: Task) => !today || !data?.due.some((d) => d.id === t.id);
  const active = view.tasks.filter(visible),
    unscheduled = waiting.filter(visible);
  return (
    <>
      {today && data && <Reminders data={data} />}
      {(active.length > 0 || unscheduled.length > 0) && (
        <section className="panel tasks">
          <h2>To do{today ? "" : ` on ${dayName(view.day, view.today)}`}</h2>
          {active.map((t) => (
            <TaskRow key={t.id} task={t} today={view.today} showDay={false} />
          ))}
          {unscheduled.length > 0 && (
            <select
              aria-label="Add from your list"
              value=""
              onChange={async (e) => {
                try {
                  await api(`/tasks/${e.target.value}`, "PATCH", { day: view.day });
                  announceChange();
                } catch (x) {
                  toast({ text: (x as Error).message });
                }
              }}
            >
              <option value="">+ Add from your list ({unscheduled.length})</option>
              {unscheduled.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          )}
        </section>
      )}
    </>
  );
}
