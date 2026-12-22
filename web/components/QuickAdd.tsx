"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { announceChange, api, useApi } from "@/lib/api";
import { addDays, dateRange, dayMonth, daysBetween, entryWhen } from "@/lib/time";
import { CHAPTER_TYPES, type AppStatus, type ChapterType, type DraftChapter, type Entry, type EntryValues, type Suggestion } from "@/lib/types";
import { Dialog } from "./Dialog";
import { EntryFields } from "./EntryFields";
import { useShell } from "./Shell";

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

export function QuickAdd({ start, close }: { start: { day?: string; text?: string }; close: () => void }) {
  const { toast } = useShell();
  const router = useRouter();
  const { data: status } = useApi<AppStatus>("/status");
  const { data: often } = useApi<Entry[]>("/shortcuts");
  const [text, setText] = useState(start.text ?? "");
  const [day, setDay] = useState(start.day);
  const [cards, setCards] = useState<Card[]>([]);
  const [chapter, setChapter] = useState<DraftChapter | null>(null);
  const [filed, setFiled] = useState(0);
  const [thinking, setThinking] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const today = status?.today;

  useEffect(() => { input.current?.focus(); if (start.text?.startsWith(" ")) input.current?.setSelectionRange(0, 0); }, [start.text]);

  useEffect(() => {
    const words = text.trim();
    setNotice("");
    setThinking(false);
    if (!words) { setCards([]); setChapter(null); return; }
    const stop = new AbortController();
    const ask = (engine: "rules" | "claude") => api<Suggestion>("/drafts", "POST", { text: words, day, engine }, stop.signal);
    let isChapter = false;
    // The rules answer at once. Claude follows when typing stops, and never overwrites a manual change.
    const first = setTimeout(async () => {
      try {
        const found = await ask("rules");
        isChapter = !!found.draft.chapter;
        setChapter(found.draft.chapter); setFiled(found.already_logged); const cards = asCards(found); setCards((old) => combine(old, cards));
      } catch (error) { if (!stop.signal.aborted) setNotice((error as Error).message); }
    }, 180);
    const second = status?.claude && words.length >= 8 ? setTimeout(async () => {
      if (isChapter) return;
      setThinking(true);
      try {
        const found = asCards(await ask("claude"));
        // A different split of the sentence would put manual changes on the wrong entry.
        if (found.length) setCards((old) => old.length !== found.length && old.some((c) => c.touched.length) ? old : combine(old, found));
      } catch (error) {
        if (!stop.signal.aborted) setNotice(`${(error as Error).message} Showing the simple reading.`);
      } finally { if (!stop.signal.aborted) setThinking(false); }
    }, 1400) : undefined;
    return () => { stop.abort(); clearTimeout(first); clearTimeout(second); };
  }, [text, day, status?.claude]);

  const edit = (index: number, next: Partial<EntryValues>) => setCards((all) => all.map((card, i) => {
    if (i !== index) return card;
    const fields = Object.keys(next).map(fieldOf);
    return { ...card, values: { ...card.values, ...next }, touched: [...new Set([...card.touched, ...fields])], guessed: card.guessed.filter((g) => !fields.includes(g)) };
  }));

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
      const saved = await api<Entry[]>("/entries", "POST", cards.map((c) => ({ ...c.values, said: text.trim() })));
      announceChange(); close();
      toast({
        text: `Saved: ${saved.map((e) => e.title).join(", ")}${saved[0].day === today ? "" : ` on ${dayMonth(saved[0].day)}`}`,
        undo: async () => { for (const entry of saved) await api(`/entries/${entry.id}`, "DELETE"); announceChange(); },
      });
    } catch (error) { setNotice((error as Error).message); setBusy(false); }
  };

  const ready = chapter ? !!chapter.title.trim() : cards.length > 0 && cards.every((c) => c.values.title.trim());
  // The chips follow the sentence ("yesterday"), and tapping one overrules it.
  const shownDay = cards[0]?.values.day ?? day ?? today;
  const isOther = !!shownDay && !!today && shownDay !== today && shownDay !== addDays(today, -1);
  const pick = (next: string) => { setDay(next); cards.forEach((_, i) => edit(i, { day: next })); };
  return (
    <Dialog title="Log" close={close} action={<button type="button" className="primary" disabled={!ready || busy} onClick={save}>{chapter ? "Create" : cards.length > 1 ? `Save ${cards.length}` : "Save"}</button>}>
      <textarea ref={input} className="say" aria-label="What did you do?" rows={3} maxLength={600} value={text} placeholder="Dinner at Old Mill with Alex, 8 to 10:30"
        onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && ready) { e.preventDefault(); save(); } }} />
      {today && !chapter && <div className="row"><small>Day</small>
        <button type="button" className="chip" aria-pressed={shownDay === today} onClick={() => pick(today)}>Today</button>
        <button type="button" className="chip" aria-pressed={shownDay === addDays(today, -1)} onClick={() => pick(addDays(today, -1))}>Yesterday</button>
        <label className="chip pick" data-on={isOther}>{isOther ? dayMonth(shownDay) : "Pick a date"}<input type="date" aria-label="Pick a date" value={shownDay} onChange={(e) => e.target.value && pick(e.target.value)} /></label>
      </div>}
      {notice && <p className="notice" role="alert">{notice}</p>}

      {!text.trim() && !!often?.length && <section><h2 className="eyebrow">One tap: things you log often</h2>
        <div className="often">{often.map((e) => <button type="button" key={e.id} onClick={() => { setText(`${e.title} `); input.current?.focus(); }}><strong>{e.title}</strong><small>last {dayMonth(e.day)} · {entryWhen(e)}</small></button>)}</div></section>}
      {!text.trim() && <section><h2 className="eyebrow">Try</h2><div className="row">
        {["gym 6 to 8 this morning", "ran 15 km for 2 hours on Tuesday", "Japan 12–26 Oct with Robin"].map((t) => <button type="button" className="chip" key={t} onClick={() => setText(t)}>{t}</button>)}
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

      {!chapter && cards.length > 0 && <section aria-busy={thinking}><h2 className="eyebrow">Here’s what I understood{thinking && <em> · checking with Claude…</em>}</h2>
        {cards.map((card, i) => <div className="card-draft" key={i}>
          <EntryFields values={card.values} guessed={card.guessed} status={status} change={(next) => edit(i, next)} />
          <div className="draft-foot">
            {card.values.status === "planned" && <span className="pill c-other">Planned</span>}
            {card.inside.map((title) => <span className="pill c-travel" key={title}>{title}</span>)}
            {card.visits > 0 && !card.touched.includes("place") && <small className="visits">Visit {card.visits + 1} to {card.values.place?.split(",")[0]}</small>}
            {cards.length > 1 && <button type="button" className="link" onClick={() => setCards(cards.filter((_, j) => j !== i))}>Leave this one out</button>}
          </div>
        </div>)}
        {cards.some((c) => c.guessed.length) && <p className="hint">Yellow means it was filled in for you. Change anything that’s off.</p>}
      </section>}
    </Dialog>
  );
}
