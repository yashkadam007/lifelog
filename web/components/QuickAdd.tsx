"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { announceChange, api, useApi } from "@/lib/api";
import { addDays, clock, clockRange, dateRange, dayMonth, dayName, daysBetween, duration, entryWhen, fromInput, km, toInput } from "@/lib/time";
import {
  CHAPTER_TYPES,
  type AppStatus,
  type ChapterType,
  type DraftChapter,
  type Entry,
  type EntryValues,
  type Suggestion,
} from "@/lib/types";
import { Dialog } from "./Dialog";
import { EntryFields, type Detail } from "./EntryFields";
import { Icon, type IconName } from "./Icon";
import { reuse } from "./Favourites";
import { FORGOTTEN } from "./Ongoing";
import { useShell, draftKey, type Start } from "./Shell";
import { asTodo, DayChoice, ScheduleFields } from "./Tasks";
import { Adder, Choice } from "./Views";
import type { Correction, Todo, Task } from "@/lib/types";

interface Card {
  values: EntryValues;
  guessed: string[];
  touched: string[];
  inside: string[];
  visits: number;
  matches?: Task[];
  link?: string;
}
const templateCard=(values:EntryValues):Card=>({values,touched:[],guessed:[],inside:[],visits:0});
/** An entry with nothing known but its name and day. */
const plainCard = (title: string, day: string): Card => ({
  ...templateCard({
    title,
    category: "other",
    activity: null,
    status: "happened",
    day,
    start_min: null,
    end_min: null,
    duration_min: null,
    part_of_day: null,
    distance_km: null,
    place: null,
    people: [],
    foods: [],
    note: "",
  }),
  guessed: ["category", "day"],
});
export interface Backup {
  key: string;
  start: Start;
  text: string;
  day?: string;
  cards: Card[];
  todos: Todo[];
  chapter: DraftChapter | null;
  found: Entry | null;
  choices: Entry[];
  end: string | null;
  refused: boolean;
  throughout: string[];
  parsed: string;
  mode: Mode | null;
}
type Mode = "log" | "todo";
/** Stops share the trip's nights evenly, as the server's first guess does. */
const splitStops = (stops: DraftChapter["stops"], start: string, end: string) => {
  const edge = (i: number) => addDays(start, Math.round((i * daysBetween(start, end)) / stops.length));
  return stops.map((s, i) => ({ ...s, start_day: edge(i), end_day: edge(i + 1) }));
};
const randomKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, "0")).join("");

function display(field: string, value: unknown) {
  if (value == null || (Array.isArray(value) && !value.length)) return "none";
  if (field === "end_min" || field === "start_min") return clock(Number(value)) + (Number(value) >= 1440 ? " next day" : "");
  if (field === "duration_min") return `${value} minutes`;
  if (field === "distance_km") return `${value} km`;
  return Array.isArray(value) ? value.join(", ") : String(value);
}

const FIELD_OF: Record<string, string> = { start_min: "time", end_min: "time", duration_min: "time", part_of_day: "time" };
const fieldOf = (key: string) => FIELD_OF[key] ?? key;

const asCards = (s: Suggestion): Card[] =>
  s.draft.entries.map(({ guessed, ...values }, i) => ({
    values: { ...values, note: "" },
    guessed,
    touched: [],
    inside: s.inside[i] ?? [],
    visits: s.visits[i] ?? 0,
    matches: s.matches[i],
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

/** One reading of the sentence. Each detail is a chip, and tapping it opens the editor for that detail. */
function Reading({ card, today, edit, status, open, setOpen }: { card: Card; today: string; edit: (next: Partial<EntryValues>) => void; status?: AppStatus; open: Detail | null; setOpen: (detail: Detail | null) => void }) {
  const { icon } = useShell(), v = card.values;
  const part = v.part_of_day && v.part_of_day[0].toUpperCase() + v.part_of_day.slice(1);
  const time = v.start_min !== null ? clockRange(v.start_min, v.end_min) : [part ?? "Any time", v.duration_min && duration(v.duration_min)].filter(Boolean).join(", ");
  const chips: [Detail, string, IconName | null, string | false, string?][] = [
    ["what", v.title || "Name it", icon(v.category), "What", `c-${v.category}`], ["day", dayName(v.day, today) + (Math.abs(daysBetween(v.day, today)) < 2 ? "" : `, ${dayMonth(v.day)}`), null, "Day"], ["time", time, null, "Time"],
    ["distance", v.distance_km ? km(v.distance_km) : "", null, v.category === "exercise" && "Distance"], ["place", v.place ?? "", "atlas", "Place"], ["people", v.people.join(", "), "people", "People"], ["foods", v.foods.join(", "), "food", v.category === "food" && "Food"], ["note", v.note, null, "Note"],
  ];
  const unsure = (d: Detail) => card.guessed.includes(d) || (d === "what" && (card.guessed.includes("title") || card.guessed.includes("category")));
  return <><div className="got">{chips.map(([detail, text, symbol, name, tone]) => text ? <button type="button" key={detail} className={`${unsure(detail) ? "guess" : ""} ${tone ?? ""}`} aria-label={`${name || detail}: ${text}${unsure(detail) ? ", guessed" : ""}`} aria-expanded={open === detail} onClick={() => setOpen(open === detail ? null : detail)}>{symbol && <Icon name={symbol} size={15} />}<span>{text}</span></button>
    : name && <Adder key={detail} onClick={() => setOpen(open === detail ? null : detail)}>{name}</Adder>)}</div>
    {open && <EntryFields key={open} only={open} values={v} guessed={card.guessed} status={status} change={edit} />}
    {open === "day" && <div className="wrap"><button type="button" className="chip" aria-pressed={v.day === today} onClick={() => edit({ day: today })}>Today</button><button type="button" className="chip" aria-pressed={v.day === addDays(today, -1)} onClick={() => edit({ day: addDays(today, -1) })}>Yesterday</button></div>}</>;
}

export function QuickAdd({ start, backup, close }: { start: Start; backup?: Backup; close: () => void }) {
  const { toast, icon } = useShell();
  const router = useRouter();
  const { data: status } = useApi<AppStatus>("/status");
  const { data: often } = useApi<Entry[]>("/shortcuts");
  const [key] = useState(() => backup?.key ?? randomKey());
  const { data: pinned } = useApi<Entry[]>("/favourites");
  const [text, setText] = useState(backup?.text ?? start.template?.title ?? start.text ?? "");
  const [day, setDay] = useState(backup?.day ?? start.day);
  const [cards, setCards] = useState<Card[]>(backup?.cards ?? (start.template?[templateCard(start.template)]:[]));
  const [chapter, setChapter] = useState<DraftChapter | null>(backup?.chapter ?? null);
  const [todos, setTodos] = useState<Todo[]>(backup?.todos ?? []);
  // Which of the two this is, once chosen. Until then the sentence decides.
  const [mode, setMode] = useState<Mode | null>(backup?.mode ?? (start.todo ? "todo" : null));
  const [choices, setChoices] = useState<Entry[]>(backup?.choices ?? []);
  const [throughout, setThroughout] = useState<string[]>(backup?.throughout ?? []);
  const [edits, setEdits] = useState<Correction[] | null>(null);
  const [chosen, setChosen] = useState<Correction>();
  const [parsed, setParsed] = useState(backup?.parsed ?? start.template?.title.trim() ?? "");
  const restored = useRef(
    !backup?!!start.template:backup.text.trim() === backup.parsed && !!(backup.cards.length || backup.todos.length || backup.found || backup.chapter),
  );
  // What this brings to an end: chosen by its button, or found by "I'm back" and possibly turned down.
  const [found, setFound] = useState<Entry | null>(backup?.found ?? null);
  const [refused, setRefused] = useState(backup?.refused ?? false);
  const [end, setEnd] = useState<string | null>(backup?.end ?? null);
  const settled = useRef(false); // sorted into entries and to-dos by hand, so a later reading must not undo it
  const [filed, setFiled] = useState(0);
  const [opened, setOpened] = useState<[number, Detail] | null>(null);
  const counting = useRef<AbortController>(null);
  const [thinking, setThinking] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const today = status?.today;
  const finish = start.finish ?? (refused ? null : found);
  const running = finish && status ? daysBetween(finish.day, status.today) * 1440 + status.now_min - (finish.start_min ?? 0) : 0;
  const ended = end ?? (status && running <= FORGOTTEN ? toInput(status.now_min) : "");
  const guests = [...new Set(cards.flatMap((c) => c.values.people))].filter((p) => !finish?.people.includes(p));
  const [backupError, setBackupError] = useState(false);
  const state = JSON.stringify({
    key,
    start,
    text,
    day,
    cards,
    todos,
    chapter,
    found,
    choices,
    end,
    refused,
    throughout,
    parsed,
    mode,
  } satisfies Backup);
  const saving = useRef(Promise.resolve());
  useEffect(() => {
    sessionStorage.setItem(draftKey, key);
    const write = () => {
      saving.current = saving.current
        .then(() => api<void>(`/draft-backup/${key}`, "PUT", state))
        .then(() => setBackupError(false))
        .catch(() => setBackupError(true));
    };
    const timer = setTimeout(write, 100);
    const flush = () => {
      clearTimeout(timer);
      if (sessionStorage.getItem(draftKey) === key && state.length < 16000)
        void fetch(`/api/draft-backup/${key}`, {
          method: "PUT",
          keepalive: true,
          body: JSON.stringify(state),
          headers: { "X-Lifelog": "1", "Content-Type": "application/json" },
        }).catch(() => {});
    };
    window.addEventListener("pagehide", flush);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", flush);
    };
  }, [state, key]);
  const discard = () => {
    sessionStorage.removeItem(draftKey);
    void saving.current.then(() => api(`/draft-backup/${key}`, "PUT", "")).catch(() => {});
    close();
  };

  useEffect(() => {
    input.current?.focus();
    if (start.text?.startsWith(" ")) input.current?.setSelectionRange(0, 0);
  }, [start.text]);

  useEffect(() => {
    if (restored.current) return;
    counting.current?.abort();
    const words = text.trim();
    setEdits(null);
    setChosen(undefined);
    setNotice("");
    setThinking(false);
    settled.current = false;
    if (!words) {
      setCards([]);
      setChapter(null);
      setTodos([]);
      setFound(null);
      setChoices([]);
      setParsed("");
      return;
    }
    const stop = new AbortController();
    const ask = (engine: "rules" | "claude") =>
      api<Suggestion>("/drafts", "POST", { text: words, day: day ?? start.finish?.day, engine }, stop.signal);
    if (mode === "todo") {
      const timer = setTimeout(async () => {
        try {
          const { draft } = await api<Suggestion>("/drafts", "POST", { text: asTodo(words) }, stop.signal);
          if (stop.signal.aborted) return;
          const ahead = day && today && day > today ? day : null; // opened from a day still to come
          setTodos((draft.tasks.length ? draft.tasks : [{ title: words.slice(0, 160), day: null }]).map((t) => ({ ...t, day: t.day ?? ahead })));
          setCards([]);
          setChapter(null);
          setFound(null);
          setChoices([]);
          setParsed(words);
        } catch (error) {
          if (!stop.signal.aborted) setNotice((error as Error).message);
        }
      }, 180);
      return () => {
        stop.abort();
        clearTimeout(timer);
      };
    }
    // Chosen as something that happened, even when the words sound like a to-do.
    const sorted = (reading: Suggestion): [Card[], Todo[]] => {
      const { tasks } = reading.draft, cards = asCards(reading);
      return mode === "log" && today ? [[...cards, ...tasks.map((t) => plainCard(t.title, day ?? today))], []] : [cards, tasks];
    };
    let isChapter = false;
    // The rules answer at once. Claude follows when typing stops, and never overwrites a manual change.
    const first = setTimeout(async () => {
      try {
        const found = await ask("rules");
        if (stop.signal.aborted || settled.current) return;
        isChapter = !!found.draft.chapter || found.edits !== null || found.draft.finished || found.matches.some((m) => m.length > 0);
        setParsed(words);
        setEdits(found.edits);
        setChoices(found.choices);
        if (found.draft.finish_min !== null) setEnd(toInput(found.draft.finish_min));
        setChapter(found.draft.chapter);
        setFiled(found.already_logged);
        setFound(found.finishing);
        if (settled.current) return;
        const [cards, tasks] = sorted(found);
        setTodos(tasks);
        setCards((old) => combine(old, cards));
      } catch (error) {
        if (!stop.signal.aborted) setNotice((error as Error).message);
      }
    }, 180);
    const second =
      status?.claude && words.length >= 8
        ? setTimeout(async () => {
            if (isChapter) return;
            setThinking(true);
            try {
              const reading = await ask("claude"),
                [found, tasks] = sorted(reading);
              if (settled.current || stop.signal.aborted || isChapter) return;
              setFound(reading.finishing);
              setChoices(reading.choices);
              setParsed(words);
              if (found.length || tasks.length || reading.draft.finished) setTodos(tasks);
              // A different split of the sentence would put manual changes on the wrong entry.
              if (found.length || tasks.length || reading.draft.finished)
                setCards((old) => (old.length !== found.length && old.some((c) => c.touched.length) ? old : combine(old, found)));
            } catch (error) {
              if (!stop.signal.aborted) setNotice(`${(error as Error).message} Showing the simple reading.`);
            } finally {
              if (!stop.signal.aborted) setThinking(false);
            }
          }, 1400)
        : undefined;
    return () => {
      stop.abort();
      clearTimeout(first);
      clearTimeout(second);
    };
  }, [text, day, today, mode, status?.claude, start.finish?.day]);

  const edit = (index: number, next: Partial<EntryValues>) =>
    setCards((all) =>
      all.map((card, i) => {
        if (i !== index) return card;
        const fields = Object.keys(next).map(fieldOf);
        return {
          ...card,
          values: { ...card.values, ...next },
          touched: [...new Set([...card.touched, ...fields])],
          guessed: card.guessed.filter((g) => !fields.includes(g)),
        };
      }),
    );

  const setDates = (start: string, end: string) => {
    if (!chapter) return;
    const guessed = chapter.guessed.filter((g) => g !== "year");
    setChapter({ ...chapter, start_day: start, end_day: end, stops: splitStops(chapter.stops, start, end), guessed });
    counting.current?.abort();
    const { signal } = (counting.current = new AbortController());
    setFiled(0);
    api<{ entries: Entry[] }>(`/range?start=${start}&end=${end}`, "GET", undefined, signal)
      .then((found) => !signal.aborted && setFiled(found.entries.length))
      .catch(() => {}); // only a hint
  };

  const toTodo = (index: number) => {
    settled.current = true;
    const { title, day: on } = cards[index].values;
    setTodos([...todos, { title, day: today && on > today ? on : null }]);
    setCards(cards.filter((_, i) => i !== index));
  };
  const toEntry = (index: number) => {
    if (!today) return;
    settled.current = true;
    setCards([...cards, plainCard(todos[index].title, day ?? today)]);
    setTodos(todos.filter((_, i) => i !== index));
  };
  const editTodo = (index: number, next: Partial<Todo>) => {
    settled.current = true;
    setTodos(todos.map((t, i) => (i === index ? { ...t, ...next } : t)));
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      if (chosen) {
        const path = `/entries/${chosen.entry.id}`;
        const changed = await api<Entry>(path, "PATCH", { ...chosen.changes, expected: chosen.entry.updated_at });
        announceChange();
        discard();
        toast({
          text: `Updated ${chosen.entry.title}`,
          undo: async () => {
            await api(path, "PATCH", { ...chosen.before, expected: changed.updated_at });
            announceChange();
          },
        });
        return;
      }
      if (chapter) {
        const { guessed: _, ...body } = chapter;
        const { id } = await api<{ id: string }>("/chapters", "POST", { ...body, place: chapter.place?.trim() ?? "", said: text.trim() });
        announceChange();
        discard();
        toast({
          text: `Created ${chapter.title}`,
          undo: async () => {
            await api(`/chapters/${id}`, "DELETE");
            announceChange();
            router.push("/chapters/");
          },
        });
        router.push(`/chapter/?id=${id}`);
        return;
      }
      const said = text.trim(),
        parts: string[] = [];
      const entries = cards.map((c) => ({ ...c.values, said }));
      await api("/capture", "POST", {
        key,
        items: entries,
        todos,
        links: cards.map((c) => c.link || null),
        finish_id: finish?.id,
        end_min: fromInput(ended),
        throughout: guests.filter((p) => throughout.includes(p)),
      });
      if (finish) parts.push(finish.title);
      else if (entries.length)
        parts.push(entries.map((e) => e.title).join(", ") + (entries[0].day === today ? "" : ` on ${dayMonth(entries[0].day)}`));
      if (todos.length) parts.push(`to do: ${todos.map((t) => t.title).join(", ")}`);
      if (cards.some((c) => c.link)) parts.push("To-do completed");
      announceChange();
      discard();
      toast({
        text: `Saved: ${parts.join(" · ")}`,
        undo: async () => {
          await api(`/capture/${key}/undo`, "POST");
          announceChange();
        },
      });
    } catch (error) {
      setNotice((error as Error).message);
      setBusy(false);
    }
  };

  const ready =
    parsed === text.trim() &&
    (edits
      ? !!chosen
      : chapter
        ? !!chapter.title.trim() && chapter.end_day >= chapter.start_day
        : (!!finish || ((choices.length < 2 || refused) && cards.length + todos.length > 0)) &&
          cards.every((c) => c.values.title.trim()) &&
          todos.every((t) => t.title.trim()));
  const count = cards.length + todos.length;
  const kind = mode ?? (todos.length > 0 && !cards.length ? "todo" : "log"), blank = !text.trim();
  // With one entry its day also steers how the rest of the sentence is read.
  const pick = (next: string) => {
    setDay(next);
    cards.forEach((_, i) => edit(i, { day: next }));
  };
  return (
    <Dialog
      title={finish ? `Finish: ${finish.title}` : kind === "todo" ? "Add a to-do" : "Log something"}
      heading={!!finish}
      hint={notice ? "" : thinking ? "Checking with Claude…" : cards.some((c) => c.guessed.length) ? "Dashed means guessed. Tap to change it." : ""}
      close={() => {
        if (!busy) discard();
      }}
      action={
        <button type="button" className="btn solid" disabled={!ready || busy} onClick={save}>
          {edits ? "Apply" : chapter ? "Create" : count > 1 && !finish ? `Save ${count}` : "Save"}
        </button>
      }
    >
      {!finish && !edits && !chapter && (
        <Choice
          label="What to add"
          className="which"
          value={kind}
          options={[
            ["log", "Log"],
            ["todo", "To-do"],
          ]}
          change={(next) => {
            input.current?.focus();
            if (next === kind) return;
            restored.current = false;
            setMode(next);
          }}
        />
      )}
      <textarea
        ref={input}
        className="say"
        aria-label={finish ? "What happened?" : kind === "todo" ? "What do you need to do?" : "What did you do?"}
        rows={2}
        maxLength={600}
        value={text}
        placeholder={
          finish ? "Dinner with Alex at Old Mill, then a movie. Or leave this empty." : kind === "todo" ? "Fix the gate on Sunday" : "Dinner at Old Mill with Alex, 8 to 10:30"
        }
        onChange={(e) => {
          restored.current = false;
          setText(e.target.value);
          setEnd(null);
          setRefused(false);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (ready) save();
        }}
      />
      {backup && <small>Draft restored. Cancel to discard.</small>}
      {backupError && <small className="bad">Draft backup unavailable. Keep this tab open.</small>}
      {edits && (
        <section className="review">
          <h2>{edits.length ? "Which entry should change?" : "No editable match on that day"}</h2>
          {edits.map((edit) => (
            <button
              className="edit-choice"
              type="button"
              aria-pressed={chosen === edit}
              key={edit.entry.id}
              onClick={() => setChosen(edit)}
            >
              <strong>
                {edit.entry.title} · {dayMonth(edit.entry.day)} · {entryWhen(edit.entry)}
              </strong>
              {Object.entries(edit.changes).map(([field, value]) => (
                <span key={field}>
                  {field.replace(/_min$/, "").replaceAll("_", " ")}: {display(field, edit.before[field])} → {display(field, value)}
                </span>
              ))}
            </button>
          ))}
          {!edits.length && <small>Try the entry title and date. Change synced workout facts in Fitlog.</small>}
        </section>
      )}
      {!start.finish && choices.length > 1 && (
        <section>
          <h2>Which activity ended?</h2>
          <div className="wrap">
            {choices.map((e) => (
              <button
                className="chip"
                key={e.id}
                aria-pressed={finish?.id === e.id}
                onClick={() => {
                  settled.current = true;
                  setFound(e);
                  setRefused(false);
                }}
              >
                {e.title} · {dayMonth(e.day)} · {entryWhen(e)}
              </button>
            ))}
          </div>
        </section>
      )}
      {finish && (
        <div className="fields finish">
          <div className="field">
            <span>Started</span>
            <b>
              {clock(finish.start_min ?? 0)}
              {today && finish.day !== today ? `, ${dayName(finish.day, today).toLowerCase()}` : ""}
            </b>
          </div>
          <div className="field">
            <span>Ended</span>
            <input aria-label="Ended" type="time" value={ended} onChange={(e) => setEnd(e.target.value)} />
            {ended ? (
              <button type="button" className="lk" onClick={() => setEnd("")}>
                I don’t remember
              </button>
            ) : (
              <small>No end time will be saved</small>
            )}
          </div>
          {guests.map((name) => (
            <label className="field" key={name}>
              <input
                type="checkbox"
                checked={throughout.includes(name)}
                onChange={(e) => setThroughout(e.target.checked ? [...throughout, name] : throughout.filter((p) => p !== name))}
              />
              {name} was there throughout
            </label>
          ))}
          {!start.finish && (
            <button type="button" className="lk add" onClick={() => setRefused(true)}>
              This isn’t about “{finish.title}”
            </button>
          )}
        </div>
      )}
      {notice && (
        <p className="notice" role="alert">
          {notice}
        </p>
      )}

      {!finish && blank && kind === "log" && today && !!pinned?.length && (
        <section>
          <h2>Favourites</h2>
          <div className="wrap">
            {pinned.map((e) => (
              <button
                type="button"
                className={`chip c-${e.category} fav`}
                key={e.id}
                onClick={() => {
                  restored.current = true;
                  setText(e.title);
                  setParsed(e.title.trim());
                  setCards([templateCard(reuse(e, day ?? today, today))]);
                }}
              >
                <Icon name={icon(e.category)} size={15} />
                <span>{[e.title, e.reuse?.includes("place") && e.place?.name].filter(Boolean).join(" · ")}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {!finish && blank && kind === "log" && !!often?.length && (
        <section>
          <h2>You log these often</h2>
          <div className="wrap">
            {often.map((e) => (
              <button
                type="button"
                className="chip"
                key={e.id}
                onClick={() => {
                  setText(`${e.title} `);
                  input.current?.focus();
                }}
              >
                <span>{e.title}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {!finish && blank && kind === "log" && !pinned?.length && !often?.length && (
        <section>
          <h2>Try</h2>
          <div className="wrap">
            {["gym 6 to 8 this morning", "going out now", "ran 15 km for 2 hours on Tuesday", "change bike oil", "Norway 12–26 Oct with Robin"].map((t) => (
              <button type="button" className="chip" key={t} onClick={() => setText(t)}>
                <span>{t}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {chapter && (
        <section>
          <h2>This looks like a chapter</h2>
          <div className="fields">
            <div className="field">
              <span>Name</span>
              <input aria-label="Chapter name" value={chapter.title} onChange={(e) => setChapter({ ...chapter, title: e.target.value })} />
            </div>
            <div className="field">
              <span>Starts</span>
              <input
                aria-label="Chapter starts"
                type="date"
                required
                value={chapter.start_day}
                onChange={(e) =>
                  // The end moves too, so fixing the year takes one change.
                  e.target.value && setDates(e.target.value, addDays(e.target.value, daysBetween(chapter.start_day, chapter.end_day)))
                }
              />
              {chapter.guessed.includes("year") && <span className="guess">year guessed</span>}
            </div>
            <div className="field">
              <span>Ends</span>
              <input
                aria-label="Chapter ends"
                type="date"
                required
                min={chapter.start_day}
                value={chapter.end_day}
                onChange={(e) => e.target.value && setDates(chapter.start_day, e.target.value)}
              />
              <small>
                {chapter.end_day < chapter.start_day ? "before it starts" : `${daysBetween(chapter.start_day, chapter.end_day) + 1} days`}
              </small>
            </div>
            <div className="field">
              <span>Type</span>
              <select
                aria-label="Chapter type"
                value={chapter.type}
                onChange={(e) =>
                  setChapter({ ...chapter, type: e.target.value as ChapterType, guessed: chapter.guessed.filter((g) => g !== "type") })
                }
              >
                {Object.entries(CHAPTER_TYPES).map(([k, n]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
              </select>
              {chapter.guessed.includes("type") && <span className="guess">guessed</span>}
            </div>
            <div className="field">
              <span>Where</span>
              <input
                aria-label="Chapter place"
                list="chapter-places"
                value={chapter.place ?? ""}
                maxLength={160}
                placeholder="City, country"
                onChange={(e) => setChapter({ ...chapter, place: e.target.value, guessed: chapter.guessed.filter((g) => g !== "place") })}
              />
              {chapter.guessed.includes("place") && <span className="guess">guessed</span>}
              <datalist id="chapter-places">
                {status?.places.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
            {!!chapter.people.length && (
              <div className="field">
                <span>With</span>
                <b>{chapter.people.join(", ")}</b>
              </div>
            )}
            {!!chapter.stops.length && (
              <div className="field">
                <span>Stops</span>
                <b>{chapter.stops.map((s) => `${s.title} ${dateRange(s.start_day, s.end_day).replace(/ \d{4}$/, "")}`).join(" · ")}</b>
                <span className="guess">split guessed</span>
              </div>
            )}
          </div>
          {filed > 0 && (chapter.type === "trip" || chapter.type === "home") && (
            <p className="dim">
              {filed} {filed === 1 ? "entry" : "entries"} already in these dates will be filed into {chapter.title}.
            </p>
          )}
        </section>
      )}

      {!chapter && count > 0 && (
        <section aria-busy={thinking}>
          {cards.map((card, i) => (
            <div className="card-draft" key={i}>
              {today && (
                <Reading
                  card={card}
                  today={today}
                  status={status}
                  open={opened?.[0] === i ? opened[1] : null}
                  setOpen={(detail) => setOpened(detail && [i, detail])}
                  edit={(next) => (next.day && cards.length === 1 && !finish ? pick(next.day) : edit(i, next))}
                />
              )}
              {!!card.matches?.length && (
                <label className="field">
                  <span>Complete</span>
                  <select
                    aria-label="Complete matching to-do"
                    value={card.link ?? ""}
                    onChange={(e) => {
                      settled.current = true;
                      setCards(cards.map((c) => (c === card ? { ...c, link: e.target.value } : c)));
                    }}
                  >
                    <option value="">Leave to-dos open</option>
                    {card.matches.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} · {t.day ?? "No day"} {t.note}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="draft-foot">
                {card.values.status === "planned" && <span className="pill tone-grey">Planned</span>}
                {card.values.status === "ongoing" && <span className="pill tone-teal">In progress until you say you’re back</span>}
                {card.inside.map((title) => (
                  <span className="pill tone-teal" key={title}>
                    {title}
                  </span>
                ))}
                {card.visits > 0 && !card.touched.includes("place") && (
                  <small className="visits">
                    Visit {card.visits + 1} to {card.values.place?.split(",")[0]}
                  </small>
                )}
                <span className="links">
                  {!finish && (
                    <button type="button" className="lk" onClick={() => toTodo(i)}>
                      Not done yet? Make it a to-do
                    </button>
                  )}
                  {(count > 1 || finish) && (
                    <button
                      type="button"
                      className="lk"
                      onClick={() => {
                        settled.current = true;
                        setCards(cards.filter((_, j) => j !== i));
                      }}
                    >
                      Leave out
                    </button>
                  )}
                </span>
              </div>
            </div>
          ))}
          {todos.map((todo, i) => (
            <div className="card-draft" key={`todo-${i}`}>
              <div className="fields">
                <div className="field">
                  <span>To do</span>
                  <input aria-label="To do" value={todo.title} maxLength={160} onChange={(e) => editTodo(i, { title: e.target.value })} />
                </div>
                <div className="field">
                  <span>Day</span>
                  {today && <DayChoice value={todo.day} today={today} change={(on) => editTodo(i, { day: on })} />}
                </div>
                {today && <ScheduleFields value={todo} today={today} change={(change) => editTodo(i, change)} />}
              </div>
              <div className="draft-foot">
                <span className="links">
                  {mode !== "todo" && (
                    <button type="button" className="lk" onClick={() => toEntry(i)}>
                      I already did this
                    </button>
                  )}
                  {count > 1 && (
                    <button
                      type="button"
                      className="lk"
                      onClick={() => {
                        settled.current = true;
                        setTodos(todos.filter((_, j) => j !== i));
                      }}
                    >
                      Leave out
                    </button>
                  )}
                </span>
              </div>
            </div>
          ))}
        </section>
      )}
    </Dialog>
  );
}
