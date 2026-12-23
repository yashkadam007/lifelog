"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { EntryFields } from "@/components/EntryFields";
import { Pin } from "@/components/Favourites";
import { finishLabel } from "@/components/Ongoing";
import { useShell } from "@/components/Shell";
import { PersonChip, Problem } from "@/components/Views";
import { announceChange, api, useApi } from "@/lib/api";
import { dateRange, duration, entryName, entryWhen, km, shortDay } from "@/lib/time";
import { type AppStatus, type ChapterCard, type Entry, type EntryDetail, type EntryValues } from "@/lib/types";

const ANNOTATIONS: (keyof EntryValues)[] = ["place", "people", "foods", "note"];

function EditEntry({ entry, close }: { entry: Entry; close: () => void }) {
  const { data: status } = useApi<AppStatus>("/status");
  const [values, setValues] = useState<EntryValues>({ ...entry, place: entry.place?.path.join(", ") ?? null, duration_min: entry.start_min === null ? entry.minutes : null });
  const [fields, setFields] = useState(Object.entries(entry.fields));
  const [error, setError] = useState("");
  const synced = entry.source !== "manual";
  const save = async () => {
    const keys = synced ? ANNOTATIONS : ([...ANNOTATIONS, "title", "category", "activity", "day", "start_min", "end_min", "duration_min", "part_of_day", "distance_km"] as (keyof EntryValues)[]);
    const body = { ...Object.fromEntries(keys.map((k) => [k, values[k]])), fields: Object.fromEntries(fields.map(([k, v]) => [k.trim(), v.trim()]).filter(([k, v]) => k && v)) };
    try { await api(`/entries/${entry.id}`, "PATCH", body); announceChange(); close(); } catch (e) { setError((e as Error).message); }
  };
  return <Dialog title="Edit entry" close={close} action={<button type="button" className="primary" disabled={!values.title.trim()} onClick={save}>Save</button>}>
    {error && <p className="notice" role="alert">{error}</p>}
    {synced && <p className="hint">Time and distance come from {entry.source === "fitlog" ? "Fitlog" : entry.source}. Everything here is yours to add.</p>}
    <EntryFields values={values} locked={synced} status={status} change={(next) => setValues((v) => ({ ...v, ...next }))} />
    <h2 className="eyebrow">Extra fields</h2>
    <div className="fields">{fields.map(([name, value], i) => <div className="field pair" key={i}>
      <input aria-label="Field name" value={name} placeholder="Rating" maxLength={40} onChange={(e) => setFields(fields.map((f, j) => j === i ? [e.target.value, f[1]] : f))} />
      <input aria-label={`Value of ${name || "field"}`} value={value} placeholder="5 / 5" maxLength={200} onChange={(e) => setFields(fields.map((f, j) => j === i ? [f[0], e.target.value] : f))} />
    </div>)}<button type="button" className="link add" onClick={() => setFields([...fields, ["", ""]])}>+ Add field</button></div>
  </Dialog>;
}

function PlaceInChapters({ entry, inside }: { entry: Entry; inside: string[] }) {
  const { toast } = useShell();
  const { data } = useApi<{ chapters: ChapterCard[] }>("/chapters");
  const others = data?.chapters.filter((c) => !inside.includes(c.chapter.id)) ?? [];
  if (!others.length) return null;
  return <select aria-label="Add to a chapter" value="" onChange={async (e) => {
    try { await api(`/chapters/${e.target.value}/entries/${entry.id}`, "PUT", { included: true }); announceChange(); } catch (error) { toast({ text: (error as Error).message }); }
  }}><option value="">+ Add to a chapter</option>{others.map(({ chapter }) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}</select>;
}

export default function EntryPage() {
  const id = useSearchParams().get("id");
  const router = useRouter();
  const { toast, log, kind } = useShell();
  const [editing, setEditing] = useState(false);
  const { data, error } = useApi<EntryDetail>(id ? `/entries/${encodeURIComponent(id)}` : null);
  const { data: status } = useApi<AppStatus>("/status");
  if (!data) return <Problem text={error ?? (id ? undefined : "That entry isn't in your log.")} />;
  const { entry } = data;
  const act = async (work: () => Promise<unknown>) => { try { await work(); announceChange(); } catch (e) { toast({ text: (e as Error).message }); } };
  const remove = async () => {
    try {
      await api(`/entries/${entry.id}`, "DELETE");
      router.push(`/?day=${entry.day}`);
      toast({ text: `Deleted ${entry.title}`, undo: async () => { await api(`/entries/${entry.id}/restore`, "POST"); announceChange(); } });
    } catch (e) { toast({ text: (e as Error).message }); }
  };
  const again = () => log({ text: [entry.title, entry.place && `at ${entry.place.path.slice(0, 2).join(", ")}`, entry.people.length && `with ${entry.people.join(", ")}`].filter(Boolean).join(" ") + " " });
  return <>
    <p className="crumbs">{data.chapters[0] && <><Link href={`/chapter/?id=${data.chapters[0].id}`}>{data.chapters[0].title}</Link> › </>}<Link href={`/?day=${entry.day}`}>{shortDay(entry.day)}</Link></p>
    <header className="head"><div>
      <div className="row"><span className={`pill c-${entry.category}`}>{kind(entry.category)}</span>{entry.status !== "happened" && <span className="pill tone-grey">{{ planned: "Planned", ongoing: "In progress", skipped: "Skipped" }[entry.status]}</span>}</div>
      <h1>{entryName(entry).replace(" · ", " at ")}</h1>
      <span>{[shortDay(entry.day), entryWhen(entry), entry.start_min !== null && entry.minutes && duration(entry.minutes), entry.distance_km && km(entry.distance_km)].filter(Boolean).join(" · ")}</span></div>
      <div className="head-tools">
        {entry.status === "planned" && <button className="primary" onClick={() => act(() => api(`/entries/${entry.id}`, "PATCH", { status: "happened" }))}>It happened</button>}
        {entry.status === "ongoing" && <button className="primary" onClick={() => log({ finish: entry })}>{finishLabel(entry)}</button>}
        <button className="button" onClick={() => setEditing(true)}>Edit</button><button className="button" onClick={again}>Log again</button><button className="button danger" onClick={remove}>Delete</button>
      </div></header>
    <Pin key={entry.id} entry={entry}/>
    <div className="columns">
      <div className="stack">
        {entry.place && <section className="panel split"><div><Link href={`/place/?id=${entry.place.id}`}><strong>{entry.place.name}</strong></Link><small>{entry.place.path.slice(1).join(", ")}</small></div>{data.visit_count > 0 && <span className="hint">{data.visit_count} {data.visit_count === 1 ? "visit" : "visits"}{data.first_visit && data.visit_count > 1 ? ` since ${data.first_visit.slice(0, 4)}` : ""}</span>}</section>}
        {data.inside.length > 0 && <section className="panel"><h2>What happened</h2>{data.inside.map((e) => <Link className="line" key={e.id} href={`/entry/?id=${e.id}`}><span className={`tag c-${e.category}`}>{entryName(e)}</span><small>{[e.start_min !== null && entryWhen(e), e.people.length && `with ${e.people.join(", ")}`].filter(Boolean).join(" · ")}</small></Link>)}</section>}
        <section className="panel"><h2>With</h2>{entry.people.length ? <div className="row">{entry.people.map((p) => <PersonChip key={p} name={p} />)}</div> : <button className="link" onClick={() => setEditing(true)}>+ Add people</button>}</section>
        {entry.foods.length > 0 && <section className="panel"><h2>What you ate</h2><div className="row">{entry.foods.map((f) => <span className="tag tone-orange" key={f}>{f}</span>)}</div></section>}
        <section className="panel"><h2>Note</h2>{entry.note ? <p className="prose">{entry.note}</p> : <button className="link" onClick={() => setEditing(true)}>+ Add a note</button>}</section>
      </div>
      <aside>
        <section className="panel"><h2>Part of</h2>
          {data.parent && <div className="line"><Link href={`/entry/?id=${data.parent.id}`}><strong>{entryName(data.parent)}</strong><small>{entryWhen(data.parent)}</small></Link><i /></div>}
          {data.chapters.map((c) => <div className="line" key={c.id}><Link href={`/chapter/?id=${c.id}`}><strong>{c.title}</strong><small>{dateRange(c.start_day, c.end_day)}</small></Link>
            <button className="link" onClick={() => act(() => api(`/chapters/${c.id}/entries/${entry.id}`, "PUT", { included: false }))}>Remove</button></div>)}
          {!data.chapters.length && !data.parent && <p className="hint">Not in a chapter.</p>}
          <PlaceInChapters entry={entry} inside={data.chapters.map((c) => c.id)} /></section>
        {(data.before || data.after || data.overlaps.length > 0) && <section className="panel"><h2>Around this</h2>
          {([["Before", data.before], ...data.overlaps.map((o) => ["At the same time", o]), ["After", data.after]] as [string, Entry | null][]).map(([label, e]) => e && <Link className="line" key={label + e.id} href={`/entry/?id=${e.id}`}><small>{label}</small><span>{entryName(e)}</span></Link>)}</section>}
        {(Object.keys(entry.fields).length > 0 || entry.source !== "manual") && <section className="panel"><h2>Details</h2>
          {entry.source === "fitlog" && !entry.workout_fields && <p className="hint">Fitlog details are temporarily unavailable.</p>}
          {Object.entries(entry.workout_fields ?? {}).map(([k,v]) => <div className="line" key={k}><small>{k}</small><span>{v}</span></div>)}
          {Object.entries(entry.fields).map(([k, v]) => <div className="line" key={k}><small>{k}</small><span>{v}</span></div>)}
          {entry.source === "fitlog" && <div className="line"><small>From</small>{status?.fitlog_url ? <a href={status.fitlog_url}>Fitlog</a> : <span>Fitlog</span>}</div>}</section>}
      </aside>
    </div>
    {editing && <EditEntry entry={entry} close={() => setEditing(false)} />}
  </>;
}
