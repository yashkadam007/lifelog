"use client";
import Link from "next/link";
import { useState } from "react";
import { announceChange, api, useApi } from "@/lib/api";
import { addDays, clock, clockRange, dayMonthYear, entryName, entryWhen, km } from "@/lib/time";
import type { DayView, Entry } from "@/lib/types";
import { useShell } from "./Shell";
import { TaskRow } from "./Tasks";

type Pair = { manual: Entry; synced: Entry };

export function WorkoutMatches({ view }: { view: DayView }) {
  const { data, error } = useApi<Pair[]>("/workout-matches");
  const { toast } = useShell();
  const [busy, setBusy] = useState(false);
  const matches = data?.filter((p) => view.day === view.today || p.manual.day === view.day);
  if (error) return <small className="bad">Could not check workout matches: {error}</small>;
  if (!matches?.length) return null;
  const decide = async ({ manual, synced }: Pair, merge: boolean) => {
    const choice = { manual: manual.id, synced: synced.id, merge };
    setBusy(true);
    try {
      await api("/workout-matches", "POST", choice);
      announceChange();
      toast({
        text: merge ? "Kept Fitlog facts and combined your notes" : "Kept both workouts",
        undo: async () => {
          await api("/workout-matches/undo", "POST", choice);
          announceChange();
        },
      });
    } catch (e) {
      toast({ text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="panel review">
      <summary>Possible duplicate workouts · {matches.length}</summary>
      <p>Both count until you merge them. Merging keeps Fitlog’s time and distance, plus your notes, people and place.</p>
      {matches.map((pair) => (
        <section className="review-item" key={pair.manual.id + pair.synced.id}>
          <strong>{dayMonthYear(pair.manual.day)}</strong>
          {[pair.manual, pair.synced].map((e) => (
            <Link key={e.id} href={`/entry/?id=${e.id}`}>
              {e.source === "manual" ? "Manual" : "Fitlog"} · {entryName(e)} · {entryWhen(e)} {e.distance_km ? km(e.distance_km) : ""}
              <small>{[e.people.join(", "), e.note].filter(Boolean).join(" · ")}</small>
            </Link>
          ))}
          <div className="row">
            <button className="chip" disabled={busy} onClick={() => decide(pair, true)}>
              Merge into Fitlog entry
            </button>
            <button className="chip" disabled={busy} onClick={() => decide(pair, false)}>
              Keep both
            </button>
          </div>
        </section>
      ))}
    </details>
  );
}

export function Review({ view }: { view: DayView }) {
  const { log, toast } = useShell();
  const { day, today, awaiting, overdue, gaps } = view;
  const [draft, setDraft] = useState<string>();
  const [open, setOpen] = useState(false);
  const happened = view.entries.filter((e) => e.status === "happened");
  const highlights = happened.filter((e) => e.starred);
  const count = awaiting.length + overdue.length + gaps.length;
  async function change(path: string, next: object, before: object, text: string) {
    try {
      const updated = await api<Entry | undefined>(path, "PATCH", next);
      announceChange();
      toast({
        text,
        undo: async () => {
          await api(path, "PATCH", { ...before, expected: updated?.updated_at });
          announceChange();
        },
      });
      return true;
    } catch (e) {
      toast({ text: (e as Error).message });
      return false;
    }
  }
  const journal = (next: object, text: string) =>
    change(`/journal/${day}`, next, { ...("note" in next ? { note: view.note } : { skipped: view.skipped }) }, text);
  function edit(e: Entry, next: Partial<Entry>, text: string) {
    const before = Object.fromEntries(Object.keys(next).map((key) => [key, e[key as keyof Entry]]));
    return change(`/entries/${e.id}`, { ...next, expected: e.updated_at }, before, text);
  }
  return (
    <details className="panel review" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        Review day {count > 0 ? `· ${count} to review` : ""}
        <small>
          {highlights.length ? `★ ${highlights.map((e) => e.title).join(", ")} · ` : ""}
          {view.note || "Add a note or highlight"}
        </small>
      </summary>
      {open && (
        <div className="review-grid">
          <section>
            <h2>Day note</h2>
            <textarea
              aria-label="Day note"
              placeholder="What do you want to remember?"
              maxLength={5000}
              rows={3}
              value={draft ?? view.note}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button
              className="link"
              disabled={draft === undefined || draft === view.note}
              onClick={async () => {
                if (await journal({ note: draft }, "Saved day note")) setDraft(undefined);
              }}
            >
              Save note
            </button>
            {!!happened.length && (
              <>
                <h2>Highlights</h2>
                <div className="row">
                  {happened.map((e) => (
                    <button
                      className="chip"
                      key={e.id}
                      aria-pressed={e.starred}
                      onClick={() => edit(e, { starred: !e.starred }, e.starred ? "Removed highlight" : "Highlighted")}
                    >
                      {e.starred ? "★" : "☆"} {entryName(e)} · {entryWhen(e)}
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>
          <section>
            {!count && <p>No pending plans, unfinished activities, overdue tasks or gaps between entries.</p>}
            {awaiting.map((e) => (
              <div key={e.id} className="review-item">
                <Link href={`/entry/?id=${e.id}`}>
                  <strong>{entryName(e)}</strong> · {dayMonthYear(e.day)} · {entryWhen(e)}
                </Link>
                {e.status === "ongoing" ? (
                  <button className="link" onClick={() => log({ finish: e })}>
                    Finish activity
                  </button>
                ) : (
                  <div className="row">
                    <button className="chip" onClick={() => edit(e, { status: "happened" }, "Plan logged")}>
                      Confirm plan
                    </button>
                    <button className="chip" onClick={() => edit(e, { day: addDays(today, 1) }, "Moved to tomorrow")}>
                      Move to tomorrow
                    </button>
                    <button className="link" onClick={() => edit(e, { status: "skipped" }, "Plan skipped")}>
                      Skip plan
                    </button>
                  </div>
                )}
              </div>
            ))}
            {!!overdue.length && (
              <>
                <h2>Overdue</h2>
                {overdue.map((t) => (
                  <TaskRow key={t.id} task={t} today={today} />
                ))}
              </>
            )}
            {!!gaps.length && <h2>Gaps between entries</h2>}
            {gaps.map(({ start, end }) => (
              <div key={start} className="row review-item">
                <span>{clockRange(start, end)}</span>
                <button className="chip" onClick={() => log({ day, text: ` ${clock(start)} to ${clock(end)}` })}>
                  Fill gap
                </button>
                <button className="link" onClick={() => journal({ skipped: [...view.skipped, [start, end]] }, "Gap skipped")}>
                  Skip gap
                </button>
              </div>
            ))}
            {!!view.skipped.length && (
              <button className="link" onClick={() => journal({ skipped: [] }, "Showing gaps")}>
                Show skipped gaps
              </button>
            )}
          </section>
        </div>
      )}
    </details>
  );
}
