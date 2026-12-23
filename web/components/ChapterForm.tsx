"use client";
import { useState } from "react";
import { announceChange, api, useApi } from "@/lib/api";
import { CHAPTER_TYPES, type Chapter, type ChapterCard, type ChapterType } from "@/lib/types";
import { Dialog } from "./Dialog";
import { useShell } from "./Shell";

export function ChapterForm({ chapter, inside, today, close, done }: { chapter?: Chapter; inside?: Chapter; today: string; close: () => void; done: (id: string) => void }) {
  const [form, setForm] = useState({
    title: chapter?.title ?? "", type: chapter?.type ?? inside?.type ?? ("trip" as ChapterType), start_day: chapter?.start_day ?? inside?.start_day ?? today,
    end_day: chapter ? chapter.end_day : inside?.end_day ?? null, parent_id: chapter?.parent_id ?? inside?.id ?? null, rule_category: chapter?.rule_category ?? null,
    rule_word: chapter?.rule_word ?? "", goal: chapter?.goal ?? "", note: chapter?.note ?? "", people: chapter?.people.join(", ") ?? "",
    place: (chapter ?? inside)?.place?.path.join(", ") ?? "",
  });
  const { status } = useShell();
  const [error, setError] = useState("");
  const { data } = useApi<{ chapters: ChapterCard[] }>("/chapters");
  const set = (next: Partial<typeof form>) => setForm({ ...form, ...next });
  const everything = form.type === "trip" || form.type === "home";
  const save = async () => {
    const body = { ...form, people: form.people.split(",").map((p) => p.trim()).filter(Boolean), rule_word: form.rule_word || null };
    try {
      const { id } = await api<{ id: string }>(chapter ? `/chapters/${chapter.id}` : "/chapters", chapter ? "PUT" : "POST", body);
      announceChange(); done(id);
    } catch (e) { setError((e as Error).message); }
  };
  return <Dialog title={chapter ? "Edit chapter" : inside ? `Inside ${inside.title}` : "New chapter"} close={close} action={<button type="button" className="primary" disabled={!form.title.trim()} onClick={save}>{chapter ? "Save" : "Create"}</button>}>
    {error && <p className="notice" role="alert">{error}</p>}
    <div className="fields">
      <div className="field"><span>Name</span><input aria-label="Name" autoFocus value={form.title} maxLength={120} placeholder="Japan" onChange={(e) => set({ title: e.target.value })} /></div>
      <div className="field"><span>Type</span><select aria-label="Type" value={form.type} onChange={(e) => set({ type: e.target.value as ChapterType })}>{Object.entries(CHAPTER_TYPES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
      <div className="field"><span>Starts</span><input aria-label="Starts" type="date" required value={form.start_day} onChange={(e) => e.target.value && set({ start_day: e.target.value })} /></div>
      <div className="field"><span>Ends</span><input aria-label="Ends" type="date" value={form.end_day ?? ""} min={form.start_day} onChange={(e) => set({ end_day: e.target.value || null })} />{!form.end_day && <small className="hint">ongoing</small>}</div>
      <div className="field"><span>Where</span><input aria-label="Where" list="chapter-places" value={form.place} maxLength={160} placeholder="City, country" onChange={(e) => set({ place: e.target.value })} />
        <datalist id="chapter-places">{status?.places.map((p) => <option key={p} value={p} />)}</datalist></div>
      <div className="field"><span>With</span><input aria-label="With" value={form.people} placeholder="Names, separated by commas" onChange={(e) => set({ people: e.target.value })} /></div>
      <div className="field"><span>Goal</span><input aria-label="Goal" value={form.goal} maxLength={300} placeholder="Optional" onChange={(e) => set({ goal: e.target.value })} /></div>
      <div className="field"><span>Inside</span><select aria-label="Inside" value={form.parent_id ?? ""} onChange={(e) => set({ parent_id: e.target.value || null })}><option value="">Nothing</option>{data?.chapters.filter((c) => c.chapter.id !== chapter?.id).map(({ chapter: c }) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></div>
    </div>
    <h2 className="eyebrow">What counts</h2>
    <div className="fields">
      <div className="field"><span>Kind</span><select aria-label="Only this kind" value={form.rule_category ?? ""} onChange={(e) => set({ rule_category: e.target.value || null })}><option value="">Any</option>{status?.categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></div>
      <div className="field"><span>Mentions</span><input aria-label="Mentions the word" value={form.rule_word} maxLength={40} placeholder="run" onChange={(e) => set({ rule_word: e.target.value })} /></div>
    </div>
    <p className="hint">{form.rule_category || form.rule_word ? "Only matching entries in these dates are added." : everything ? "Everything you log in these dates is added." : "Nothing is added by itself. Set what counts, or add entries one at a time from their page."}</p>
  </Dialog>;
}
