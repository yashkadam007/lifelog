"use client";
import Link from "next/link";
import { useState } from "react";
import { announceChange, api, useApi } from "@/lib/api";
import { addDays, clock, clockRange, comingWeekday, duration, fromInput, shortDay, toInput, weekdayIndex } from "@/lib/time";
import type { Options, Task } from "@/lib/types";
import { useShell } from "./Shell";
import { Problem } from "./Views";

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

export function Planner({ today, initial, minutes = 0 }: { today: string; initial?: string; minutes?: number }) {
  const saturday = comingWeekday(today, 5),
    sunday = comingWeekday(today, 6);
  const [day, setDay] = useState(initial ?? (weekdayIndex(today) === 6 ? sunday : saturday));
  const { data, error } = useApi<Options>(`/planner?day=${day}`);
  return (
    <div className="stack planner">
      <div className="row">
        {[...new Set([today, saturday, sunday])].map((d) => (
          <button className="chip" aria-pressed={d === day} key={d} onClick={() => setDay(d)}>
            {shortDay(d)}
          </button>
        ))}
        <label className="chip pick" data-on={![today, saturday, sunday].includes(day)}>
          {[today, saturday, sunday].includes(day) ? "Other date" : shortDay(day)}
          <input
            type="date"
            aria-label="Planning date"
            min={today}
            value={day}
            onChange={(e) => e.target.value >= today && setDay(e.target.value)}
          />
        </label>
      </div>
      <small>
        Openings use your waking hours, timed Lifelog entries and scheduled tasks. Other calendars and untimed plans aren’t included.
      </small>
      <Problem text={error} />
      {data && <Windows key={day} options={data} minutes={minutes} />}
    </div>
  );
}

function Estimate({ task }: { task: Task }) {
  const { toast } = useShell();
  const [value, setValue] = useState("");
  return (
    <form
      className="row"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api(`/tasks/${task.id}`, "PATCH", { estimate_min: Number(value) });
          announceChange();
        } catch (e) {
          toast({ text: (e as Error).message });
        }
      }}
    >
      <label>
        {task.title}{" "}
        <input
          aria-label={`Minutes for ${task.title}`}
          type="number"
          min={1}
          max={1440}
          required
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />{" "}
        min
      </label>
      <button className="link">Set estimate</button>
    </form>
  );
}

function Windows({ options, minutes }: { options: Options; minutes: number }) {
  const { toast, kind } = useShell();
  const { day, windows, candidates, reserved, untimed } = options;
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      windows.findIndex((w) => w.end - w.start >= minutes),
    ),
  );
  const [start, setStart] = useState<number | null>(null);
  const [limit, setLimit] = useState(minutes || 0);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const window = windows[index] ?? windows[0];
  const from = start ?? window?.start ?? 0;
  const capacity = window && from >= window.start ? Math.max(0, Math.min(window.end - from, limit || 1440)) : 0;
  const tasks = picked.map((id) => candidates.find((t) => t.id === id)).filter((t): t is Task => !!t?.estimate_min);
  const total = tasks.reduce((n, t) => n + t.estimate_min!, 0);
  const eligible = candidates.filter((t) => t.estimate_min && (t.estimate_min <= capacity || picked.includes(t.id)));
  const missing = candidates.filter((t) => !t.estimate_min);
  const release = async (t: Task) => {
    const request = { day, start: t.planned_min, items: [{ day, id: t.id, estimate_min: t.estimate_min }] };
    setBusy(true);
    try {
      await api("/planner?undo=true", "POST", request);
      setPicked([]);
      setStart(null);
      setIndex(0);
      announceChange();
      toast({
        text: `${t.title} is still on ${shortDay(day)}. Choose a new time.`,
        undo: async () => {
          await api("/planner", "POST", request);
          announceChange();
        },
      });
    } catch (e) {
      toast({ text: (e as Error).message });
      announceChange();
    } finally {
      setBusy(false);
    }
  };
  const confirm = async () => {
    const request = { day, start: from, items: tasks.map(({ id, day, estimate_min }) => ({ id, day, estimate_min })) };
    setBusy(true);
    try {
      await api("/planner", "POST", request);
      setPicked([]);
      setStart(null);
      setIndex(0);
      announceChange();
      toast({
        text: `Scheduled ${tasks.length} for ${shortDay(day)}`,
        undo: async () => {
          await api("/planner?undo=true", "POST", request);
          announceChange();
        },
      });
    } catch (e) {
      toast({ text: (e as Error).message });
      announceChange();
    } finally {
      setBusy(false);
    }
  };
  let cursor = from;
  return (
    <>
      <div>
        <Link className="link" href={`/?day=${day}`}>
          View {shortDay(day)}
        </Link>
        {reserved.map((t) => (
          <p key={t.id}>
            {clock(t.planned_min!)} · {t.title} · {duration(t.estimate_min!)}{" "}
            <button className="link" disabled={busy} onClick={() => release(t)}>
              Release time
            </button>
          </p>
        ))}
        {!!untimed.length && <p className="hint">Also planned without times: {untimed.join(", ")}</p>}
      </div>
      {!window ? (
        <p>No openings left in your waking hours. Try another date.</p>
      ) : (
        <>
          <div className="row">
            {windows.map((w, i) => (
              <button
                key={w.start}
                className="chip"
                aria-pressed={window === w}
                onClick={() => {
                  setIndex(i);
                  setStart(null);
                  setPicked([]);
                }}
              >
                {clockRange(w.start, w.end)} · {duration(w.end - w.start)}
              </button>
            ))}
          </div>
          <div className="row">
            <label>
              Start{" "}
              <input
                type="time"
                value={toInput(from)}
                min={toInput(window.start)}
                max={toInput(window.end - 1)}
                onChange={(e) => setStart(fromInput(e.target.value))}
              />
            </label>
            <label>
              Limit{" "}
              <input
                type="number"
                aria-label="Time budget in minutes"
                min={1}
                max={1440}
                placeholder="All"
                value={limit || ""}
                onChange={(e) => setLimit(Number(e.target.value))}
              />{" "}
              min
            </label>
          </div>
          <div>
            <h2>{duration(capacity)} available in this opening</h2>
            <small>
              Undated, overdue and same-day tasks, earliest deadline first. Tasks waiting on other work stay off this list.
            </small>
            {!eligible.length && <p>No estimated tasks fit this opening.</p>}
            {eligible.map((t) => (
              <label key={t.id} className="plan-option">
                <input
                  type="checkbox"
                  checked={picked.includes(t.id)}
                  disabled={!picked.includes(t.id) && total + t.estimate_min! > capacity}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, t.id] : picked.filter((id) => id !== t.id))}
                />
                <span>
                  {t.title}
                  <small>
                    {[
                      t.category && kind(t.category),
                      t.deadline && `Due ${shortDay(t.deadline)}`,
                      t.day && t.day !== day && `Moves from ${shortDay(t.day)}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                <b>{duration(t.estimate_min!)}</b>
              </label>
            ))}
          </div>
          {!!tasks.length && (
            <div className="plan-preview">
              <strong>
                {shortDay(day)} · {duration(total)} selected
              </strong>
              {tasks.map((t) => {
                const begin = cursor;
                cursor += t.estimate_min!;
                return (
                  <p key={t.id}>
                    {clockRange(begin, cursor)} · {t.title}
                  </p>
                );
              })}
              {total > capacity && <p className="bad">Choose a longer opening or remove a task.</p>}
              <button className="primary" disabled={busy || total > capacity || tasks.length !== picked.length} onClick={confirm}>
                Confirm plan
              </button>
              <button className="link" onClick={() => setPicked([])}>
                Clear selection
              </button>
            </div>
          )}
        </>
      )}
      {!!missing.length && (
        <details>
          <summary>Needs an estimate · {missing.length}</summary>
          {missing.map((t) => (
            <Estimate task={t} key={t.id} />
          ))}
        </details>
      )}
    </>
  );
}
