"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { announceChange, api, useApi } from "@/lib/api";
import { addDays, clock, dateRange, dayMonth, dayName, daysBetween, entryWhen, fromInput, toInput } from "@/lib/time";
import { CHAPTER_TYPES, type AppStatus, type ChapterType, type DraftChapter, type Entry, type EntryValues, type Suggestion } from "@/lib/types";
import { Dialog } from "./Dialog";
import { EntryFields } from "./EntryFields";
import { FORGOTTEN } from "./Ongoing";
import { useShell, type Start } from "./Shell";
import { DayChoice } from "./Tasks";

interface Todo { title: string; day: string | null }
interface Card { values: EntryValues; guessed: string[]; touched: string[]; inside: string[]; visits: number }

const FIELD_OF: Record<string, string> = { start_min: "time", end_min: "time", duration_min: "time", part_of_day: "time" };
const fieldOf = (key: string) => FIELD_OF[key] ?? key;

const asCards = (s: Suggestion): Card[] => s.draft.entries.map(({ guessed, ...values }, i) => ({
  values: { ...values, note: "" }, guessed, touched: [], inside: s.inside[i] ?? [], visits: s.visits[i] ?? 0,
}));

/** Take the newer reading, except for anything the person has already changed by hand. */
function combine(old: Card[], next: Card[]): Card[] {
  return next.map((card, i) => {
    if (!old[i]?.touched.length) return card;
    const { touched } = old[i];
    const mine = Object.fromEntries(Object.entries(old[i].values).filter(([key]) => touched.includes(fieldOf(key))));
    return { ...card, values: { ...card.values, ...mine }, touched, guessed: card.guessed.filter((g) => !touched.includes(g)) };
  });
}

export function QuickAdd({ start, close }: { start: Start; close: () => void }) {
  const { toast } = useShell();
  const router = useRouter();
  const { data: status } = useApi<AppStatus>("/status");
  const { data: often } = useApi<Entry[]>("/shortcuts");
  const [text, setText] = useState(start.text ?? "");
  const [day, setDay] = useState(start.day);
  const [cards, setCards] = useState<Card[]>([]);
  const [chapter, setChapter] = useState<DraftChapter | null>(null);
  const [todos, setTodos] = useState<Todo[]>([]);
  // What this brings to an end: chosen by its button, or found by "I'm back" and possibly turned down.
  const [found, setFound] = useState<Entry | null>(null);
  const [refused, setRefused] = useState(false);
  const [end, setEnd] = useState<string | null>(null);
  const settled = useRef(false); // sorted into entries and to-dos by hand, so a later reading must not undo it
  const [filed, setFiled] = useState(0);
  const [thinking, setThinking] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const today = status?.today;
  const finish = start.finish ?? (refused ? null : found);
  const running = finish && status ? daysBetween(finish.day, status.today) * 1440 + status.now_min - (finish.start_min ?? 0) : 0;
  const ended = end ?? (status && running <= FORGOTTEN ? toInput(status.now_min) : "");

  useEffect(() => { input.current?.focus(); if (start.text?.startsWith(" ")) input.current?.setSelectionRange(0, 0); }, [start.text]);

  useEffect(() => {
    const words = text.trim();
    setNotice("");
    setThinking(false);
    settled.current = false;
    if (!words) { setCards([]); setChapter(null); setTodos([]); setFound(null); return; }
    const stop = new AbortController();
    const ask = (engine: "rules" | "claude") => api<Suggestion>("/drafts", "POST", { text: words, day: day ?? start.finish?.day, engine }, stop.signal);
    let isChapter = false;
    // The rules answer at once. Claude follows when typing stops, and never overwrites a manual change.
    const first = setTimeout(async () => {
      try {
        const found = await ask("rules");
        isChapter = !!found.draft.chapter;
        setChapter(found.draft.chapter); setFiled(found.already_logged); setFound(found.finishing);
        if (settled.current) return;
        const cards = asCards(found);
        setTodos(found.draft.tasks); setCards((old) => combine(old, cards));
      } catch (error) { if (!stop.signal.aborted) setNotice((error as Error).message); }
    }, 180);
    const second = status?.claude && words.length >= 8 ? setTimeout(async () => {
      if (isChapter) return;
      setThinking(true);
      try {
        const reading = await ask("claude"), found = asCards(reading);
        setFound(reading.finishing);
        if (settled.current) return;
        if (found.length || reading.draft.tasks.length || reading.draft.finished) setTodos(reading.draft.tasks);
        // A different split of the sentence would put manual changes on the wrong entry.
        if (found.length || reading.draft.tasks.length || reading.draft.finished) setCards((old) => old.length !== found.length && old.some((c) => c.touched.length) ? old : combine(old, found));
      } catch (error) {
        if (!stop.signal.aborted) setNotice(`${(error as Error).message} Showing the simple reading.`);
      } finally { if (!stop.signal.aborted) setThinking(false); }
    }, 1400) : undefined;
    return () => { stop.abort(); clearTimeout(first); clearTimeout(second); };
  }, [text, day, status?.claude, start.finish?.day]);

  const edit = (index: number, next: Partial<EntryValues>) => setCards((all) => all.map((card, i) => {
    if (i !== index) return card;
    const fields = Object.keys(next).map(fieldOf);
    return { ...card, values: { ...card.values, ...next }, touched: [...new Set([...card.touched, ...fields])], guessed: card.guessed.filter((g) => !fields.includes(g)) };
  }));

  const toTodo = (index: number) => {
    settled.current = true;
    const { title, day: on } = cards[index].values;
    setTodos([...todos, { title, day: today && on > today ? on : null }]); setCards(cards.filter((_, i) => i !== index));
  };
  const toEntry = (index: number) => {
    if (!today) return;
    settled.current = true;
    const values: EntryValues = { title: todos[index].title, category: "other", activity: null, status: "happened", day: today, start_min: null, end_min: null, duration_min: null, part_of_day: null, distance_km: null, place: null, people: [], foods: [], note: "" };
    setCards([...cards, { values, guessed: ["category", "day"], touched: [], inside: [], visits: 0 }]); setTodos(todos.filter((_, i) => i !== index));
  };
  const editTodo = (index: number, next: Partial<Todo>) => { settled.current = true; setTodos(todos.map((t, i) => i === index ? { ...t, ...next } : t)); };

  const save = async () => {
    if (busy) return;
    setBusy(true); setNotice("");
    try {
      if (chapter) {
        const { guessed: _, ...body } = chapter;
        const { id } = await api<{ id: string }>("/chapters", "POST", body);
        announceChange(); close();
        toast({ text: `Created ${chapter.title}`, undo: async () => { await api(`/chapters/${id}`, "DELETE"); announceChange(); router.push("/chapters/"); } });
        router.push(`/chapter/?id=${id}`);
        return;
      }
      const undo: (() => Promise<unknown>)[] = [], said = text.trim(), parts: string[] = [];
      const entries = cards.map((c) => ({ ...c.values, said }));
      if (finish) {
        const [whole, ...inner] = await api<Entry[]>(`/entries/${finish.id}/finish`, "POST", { end_min: fromInput(ended), entries });
        parts.push(`${whole.title}, ${entryWhen(whole)}`);
        undo.push(...inner.map((e) => () => api(`/entries/${e.id}`, "DELETE")), () => api(`/entries/${finish.id}`, "PATCH", { status: "ongoing", end_min: null, people: finish.people }));
      } else if (entries.length) {
        const saved = await api<Entry[]>("/entries", "POST", entries);
        parts.push(`${saved.map((e) => e.title).join(", ")}${saved[0].status === "ongoing" ? `, ${entryWhen(saved[0])}` : saved[0].day === today ? "" : ` on ${dayMonth(saved[0].day)}`}`);
        undo.push(...saved.map((e) => () => api(`/entries/${e.id}`, "DELETE")));
      }
      setCards([]); // already saved, if the to-dos below fail and Save is pressed again
      if (todos.length) {
        const saved = await api<{ id: string; title: string }[]>("/tasks", "POST", todos);
        parts.push(`to do: ${saved.map((t) => t.title).join(", ")}`);
        undo.push(...saved.map((t) => () => api(`/tasks/${t.id}`, "DELETE")));
      }
      announceChange(); close();
      toast({ text: `Saved: ${parts.join(" · ")}`, undo: async () => { for (const step of undo) await step(); announceChange(); } });
    } catch (error) { setNotice((error as Error).message); setBusy(false); }
  };

  const ready = chapter ? !!chapter.title.trim() : (!!finish || cards.length + todos.length > 0) && cards.every((c) => c.values.title.trim()) && todos.every((t) => t.title.trim());
  const count = cards.length + todos.length;
  // The chips follow the sentence ("yesterday"), and tapping one overrules it.
  const shownDay = cards[0]?.values.day ?? day ?? today;
  const isOther = !!shownDay && !!today && shownDay !== today && shownDay !== addDays(today, -1);
  const pick = (next: string) => { setDay(next); cards.forEach((_, i) => edit(i, { day: next })); };
  return (
    <Dialog title={finish ? `Finish: ${finish.title}` : "Log"} close={close} action={<button type="button" className="primary" disabled={!ready || busy} onClick={save}>{chapter ? "Create" : count > 1 && !finish ? `Save ${count}` : "Save"}</button>}>
      <textarea ref={input} className="say" aria-label={finish ? "What happened?" : "What did you do?"} rows={3} maxLength={600} value={text} placeholder={finish ? "Dinner with Alex at Old Mill, then a movie. Or leave this empty." : "Dinner at Old Mill with Alex, 8 to 10:30"}
        onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && ready) { e.preventDefault(); save(); } }} />
      {finish && <div className="fields finish">
        <div className="field"><span>Started</span><b>{clock(finish.start_min ?? 0)}{today && finish.day !== today ? `, ${dayName(finish.day, today).toLowerCase()}` : ""}</b></div>
        <div className="field"><span>Ended</span><input aria-label="Ended" type="time" value={ended} onChange={(e) => setEnd(e.target.value)} />{ended ? <button type="button" className="link" onClick={() => setEnd("")}>I don’t remember</button> : <small>No end time will be saved</small>}</div>
        {!start.finish && <button type="button" className="link add" onClick={() => setRefused(true)}>This isn’t about “{finish.title}”</button>}
      </div>}
      {today && !chapter && !finish && cards.length > 0 && <div className="row"><small>Day</small>
        <button type="button" className="chip" aria-pressed={shownDay === today} onClick={() => pick(today)}>Today</button>
        <button type="button" className="chip" aria-pressed={shownDay === addDays(today, -1)} onClick={() => pick(addDays(today, -1))}>Yesterday</button>
        <label className="chip pick" data-on={isOther}>{isOther ? dayMonth(shownDay) : "Pick a date"}<input type="date" aria-label="Pick a date" value={shownDay} onChange={(e) => e.target.value && pick(e.target.value)} /></label>
      </div>}
      {notice && <p className="notice" role="alert">{notice}</p>}

      {!finish && !text.trim() && !!often?.length && <section><h2 className="eyebrow">One tap: things you log often</h2>
        <div className="often">{often.map((e) => <button type="button" key={e.id} onClick={() => { setText(`${e.title} `); input.current?.focus(); }}><strong>{e.title}</strong><small>last {dayMonth(e.day)} · {entryWhen(e)}</small></button>)}</div></section>}
      {!finish && !text.trim() && <section><h2 className="eyebrow">Try</h2><div className="row">
        {["gym 6 to 8 this morning", "going out now", "ran 15 km for 2 hours on Tuesday", "change bike oil", "Japan 12–26 Oct with Robin"].map((t) => <button type="button" className="chip" key={t} onClick={() => setText(t)}>{t}</button>)}
      </div></section>}

      {chapter && <section><h2 className="eyebrow">This looks like a chapter</h2>
        <div className="fields">
          <div className="field"><span>Name</span><input aria-label="Chapter name" value={chapter.title} onChange={(e) => setChapter({ ...chapter, title: e.target.value })} /></div>
          <div className="field"><span>Dates</span><b>{dateRange(chapter.start_day, chapter.end_day)} · {daysBetween(chapter.start_day, chapter.end_day) + 1} days</b></div>
          <div className="field"><span>Type</span><select aria-label="Chapter type" value={chapter.type} onChange={(e) => setChapter({ ...chapter, type: e.target.value as ChapterType, guessed: chapter.guessed.filter((g) => g !== "type") })}>
            {Object.entries(CHAPTER_TYPES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>{chapter.guessed.includes("type") && <span className="guess">guessed</span>}</div>
          {!!chapter.people.length && <div className="field"><span>With</span><b>{chapter.people.join(", ")}</b></div>}
          {!!chapter.stops.length && <div className="field"><span>Stops</span><b>{chapter.stops.map((s) => `${s.title} ${dateRange(s.start_day, s.end_day).replace(/ \d{4}$/, "")}`).join(" · ")}</b><span className="guess">split guessed</span></div>}
        </div>
        {filed > 0 && (chapter.type === "trip" || chapter.type === "home") && <p className="hint">{filed} {filed === 1 ? "entry" : "entries"} already in these dates will be filed into {chapter.title}.</p>}
      </section>}

      {!chapter && count > 0 && <section aria-busy={thinking}><h2 className="eyebrow">{finish ? "What happened" : "Here’s what I understood"}{thinking && <em> · checking with Claude…</em>}</h2>
        {cards.map((card, i) => <div className="card-draft" key={i}>
          <EntryFields values={card.values} guessed={card.guessed} status={status} change={(next) => edit(i, next)} />
          <div className="draft-foot">
            {card.values.status === "planned" && <span className="pill tone-grey">Planned</span>}
            {card.values.status === "ongoing" && <span className="pill tone-teal">In progress until you say you’re back</span>}
            {card.inside.map((title) => <span className="pill tone-teal" key={title}>{title}</span>)}
            {card.visits > 0 && !card.touched.includes("place") && <small className="visits">Visit {card.visits + 1} to {card.values.place?.split(",")[0]}</small>}
            <span className="links">{!finish && <button type="button" className="link" onClick={() => toTodo(i)}>Not done yet? Make it a to-do</button>}
              {(count > 1 || finish) && <button type="button" className="link" onClick={() => { settled.current = true; setCards(cards.filter((_, j) => j !== i)); }}>Leave out</button>}</span>
          </div>
        </div>)}
        {todos.map((todo, i) => <div className="card-draft" key={`todo-${i}`}>
          <div className="fields"><div className="field"><span>To do</span><input aria-label="To do" value={todo.title} maxLength={160} onChange={(e) => editTodo(i, { title: e.target.value })} /></div>
            <div className="field"><span>Day</span>{today && <DayChoice value={todo.day} today={today} change={(on) => editTodo(i, { day: on })} />}</div></div>
          <div className="draft-foot"><span className="links"><button type="button" className="link" onClick={() => toEntry(i)}>I already did this</button>
            {count > 1 && <button type="button" className="link" onClick={() => { settled.current = true; setTodos(todos.filter((_, j) => j !== i)); }}>Leave out</button>}</span></div>
        </div>)}
        {cards.some((c) => c.guessed.length) && <p className="hint">Yellow means it was filled in for you. Change anything that’s off.</p>}
      </section>}
    </Dialog>
  );
}
