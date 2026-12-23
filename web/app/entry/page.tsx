"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { EntryFields, type Detail } from "@/components/EntryFields";
import { Pin } from "@/components/Favourites";
import { Icon } from "@/components/Icon";
import { finishLabel } from "@/components/Ongoing";
import { useShell } from "@/components/Shell";
import { Adder, count, Crumb, Head, Kind, Menu, Note, People, Problem, useAct, useEntryChange } from "@/components/Views";
import { announceChange, api, useApi } from "@/lib/api";
import { clock, dayMonth, dayMonthYear, duration, entryName, entryWhen, fullDay, km } from "@/lib/time";
import { type AppStatus, type ChapterCard, type Entry, type EntryDetail, type EntryValues } from "@/lib/types";

type Part = Detail | "fields";
const TITLES: Record<Part, string> = { what: "What", day: "Day", time: "When", distance: "Distance", place: "Where", people: "With", foods: "Ate", note: "Note", fields: "Other details" };
const ANNOTATIONS: (keyof EntryValues)[] = ["place", "people", "foods", "note"];

function EditEntry({ entry, only, close }: { entry: Entry; only?: Part; close: () => void }) {
  const { data: status } = useApi<AppStatus>("/status");
  const [values, setValues] = useState<EntryValues>({ ...entry, place: entry.place?.path.join(", ") ?? null, duration_min: entry.start_min === null ? entry.minutes : null });
  const [fields, setFields] = useState(only === "fields" ? [...Object.entries(entry.fields), ["", ""]] : Object.entries(entry.fields));
  const [error, setError] = useState("");
  const synced = entry.source !== "manual";
  const save = async () => {
    const keys = synced ? ANNOTATIONS : ([...ANNOTATIONS, "title", "category", "activity", "day", "start_min", "end_min", "duration_min", "part_of_day", "distance_km"] as (keyof EntryValues)[]);
    const body = { ...Object.fromEntries(keys.map((k) => [k, values[k]])), fields: Object.fromEntries(fields.map(([k, v]) => [k.trim(), v.trim()]).filter(([k, v]) => k && v)) };
    try { await api(`/entries/${entry.id}`, "PATCH", body); announceChange(); close(); } catch (e) { setError((e as Error).message); }
  };
  return <Dialog title={only ? TITLES[only] : "Edit entry"} close={close} action={<button type="button" className="btn solid" disabled={!values.title.trim()} onClick={save}>Save</button>}>
    {error && <p className="notice" role="alert">{error}</p>}
    {synced && !only && <p className="hint">Time and distance come from {entry.source === "fitlog" ? "Fitlog" : entry.source}. Everything here is yours to add.</p>}
    {only !== "fields" && <EntryFields only={only} values={values} locked={synced} status={status} change={(next) => setValues((v) => ({ ...v, ...next }))} />}
    {(!only || only === "fields") && <>{!only && <h2>Other details</h2>}<div className="fields">{fields.map(([name, value], i) => <div className="field pair" key={i}>
      <input aria-label="Field name" value={name} placeholder="Rating" maxLength={40} onChange={(e) => setFields(fields.map((f, j) => j === i ? [e.target.value, f[1]] : f))} />
      <input aria-label={`Value of ${name || "field"}`} value={value} placeholder="5 / 5" maxLength={200} onChange={(e) => setFields(fields.map((f, j) => j === i ? [f[0], e.target.value] : f))} />
    </div>)}<button type="button" className="lk add" onClick={() => setFields([...fields, ["", ""]])}>+ Add field</button></div></>}
  </Dialog>;
}

function AddToChapter({ entry, inside }: { entry: Entry; inside: string[] }) {
  const act = useAct(), { data } = useApi<{ chapters: ChapterCard[] }>("/chapters");
  const others = data?.chapters.filter((c) => !inside.includes(c.chapter.id)) ?? [];
  if (!others.length) return null;
  return <label className="chip off pick"><Icon name="plus" size={13} />Add to a chapter<select aria-label="Add to a chapter" value="" onChange={(e) => act(() => api(`/chapters/${e.target.value}/entries/${entry.id}`, "PUT", { included: true }))}><option value="">Choose one</option>{others.map(({ chapter }) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}</select></label>;
}

export default function EntryPage() {
  const id = useSearchParams().get("id"), router = useRouter(), { toast, log, kind, status } = useShell(), act = useAct(), change = useEntryChange();
  const [editing, setEditing] = useState<Part | "all" | null>(null), [pinning, setPinning] = useState(false);
  const { data, error } = useApi<EntryDetail>(id ? `/entries/${encodeURIComponent(id)}` : null);
  if (!data || !status) return <Problem text={error ?? (id ? undefined : "That entry isn't in your log.")} />;
  const { entry } = data, { today } = status, planned = entry.status === "planned", details = [...Object.entries(entry.workout_fields ?? {}), ...Object.entries(entry.fields)];
  const remove = () => act(async () => {
    await api(`/entries/${entry.id}`, "DELETE");
    router.push(`/?day=${entry.day}`);
    toast({ text: `Deleted ${entry.title}`, undo: () => act(() => api(`/entries/${entry.id}/restore`, "POST")) });
  });
  const again = () => log({ text: [entry.title, entry.place && `at ${entry.place.path.slice(0, 2).join(", ")}`, entry.people.length && `with ${entry.people.join(", ")}`].filter(Boolean).join(" ") + " " });
  const near = [data.before, ...data.overlaps, entry, data.after].filter((e): e is Entry => !!e).sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : (a.start_min ?? 0) - (b.start_min ?? 0));
  const state = { planned: "Planned. ", ongoing: "Still going, ", skipped: "Skipped. ", happened: "" }[entry.status];
  return <>
    <Crumb href={`/?day=${entry.day}`}>{fullDay(entry.day, today)}</Crumb>
    <Head icon={<Kind of={entry.category} size={22} />} title={entry.title} lead={`${state}${entryWhen(entry)}${entry.start_min !== null && entry.minutes ? `, ${duration(entry.minutes)}` : ""}`}>
      {planned && <button className="btn solid" onClick={() => change(entry, { status: "happened" }, `Logged ${entry.title}`)}>It happened</button>}
      {entry.status === "ongoing" && <button className="btn solid" onClick={() => log({ finish: entry })}>{finishLabel(entry)}</button>}
      {entry.status === "happened" && <button className="btn star" aria-pressed={entry.starred} onClick={() => change(entry, { starred: !entry.starred }, entry.starred ? "Removed highlight" : "Highlighted")}><Icon name="star" size={15} />Highlight</button>}
      <button className="btn" onClick={() => setEditing("all")}>Edit</button>
      <Menu><button onClick={again}>Log again</button><button onClick={() => setPinning(true)}>{entry.reuse ? "Change favourite" : "Add to favourites"}</button>{planned && <button onClick={() => change(entry, { status: "skipped" }, `Skipped ${entry.title}`)}>Skipped</button>}<button className="bad" onClick={remove}>Delete</button></Menu></Head>
    <div className="cols">
      <div className="facts2">
        <div><small>Where</small><div className="wrap">{entry.place ? <><Link className="chip" href={`/place/?id=${entry.place.id}`}><Icon name="atlas" size={15} /><span>{entry.place.path.slice(0, 2).join(", ")}</span></Link>{data.visit_count > 0 && <small>{count(data.visit_count, "visit")}{data.first_visit && data.visit_count > 1 && ` since ${dayMonthYear(data.first_visit)}`}</small>}</> : <Adder onClick={() => setEditing("place")}>Add a place</Adder>}</div></div>
        <div><small>With</small><People names={entry.people}><Adder onClick={() => setEditing("people")}>{entry.people.length ? "Add" : "Add someone"}</Adder></People></div>
        {(entry.category === "food" || entry.foods.length > 0) && <div><small>Ate</small><div className="wrap">{entry.foods.map((f) => <Link key={f} className="chip" href={`/search/?q=${encodeURIComponent(f)}`}><span>{f}</span></Link>)}<Adder onClick={() => setEditing("foods")}>Add food</Adder></div></div>}
        {(entry.distance_km || entry.source === "fitlog") && <div><small>Workout</small><div>{entry.distance_km && km(entry.distance_km)} <small className="inline">{entry.source === "fitlog" && <>from {status.fitlog_url ? <a className="text" href={status.fitlog_url}>Fitlog</a> : "Fitlog"}</>}{entry.source === "fitlog" && !entry.workout_fields && ". Its details are unavailable right now"}</small></div></div>}
        {data.inside.length > 0 && <div><small>During it</small><div className="mini">{data.inside.map((e) => <Link key={e.id} href={`/entry/?id=${e.id}`}><span>{entryName(e)}</span><small>{[e.start_min !== null && entryWhen(e), e.people.length && `with ${e.people.join(", ")}`].filter(Boolean).join(", ")}</small></Link>)}</div></div>}
        <div><small>Part of</small><div className="wrap">{data.parent && <Link className="chip" href={`/entry/?id=${data.parent.id}`}><span>{entryName(data.parent)}</span></Link>}
          {data.chapters.map((c) => <span className="chip" key={c.id}><Link href={`/chapter/?id=${c.id}`}>{c.title}</Link><button aria-label={`Remove from ${c.title}`} onClick={() => act(async () => { await api(`/chapters/${c.id}/entries/${entry.id}`, "PUT", { included: false }); toast({ text: `Removed from ${c.title}`, undo: () => act(() => api(`/chapters/${c.id}/entries/${entry.id}`, "PUT", { included: null })) }); })}><Icon name="close" size={12} /></button></span>)}
          <AddToChapter entry={entry} inside={data.chapters.map((c) => c.id)} /></div></div>
        <div><small>Kind</small><div className="wrap"><span>{kind(entry.category)}</span></div></div>
        {details.map(([name, value]) => <div key={name}><small>{name}</small><div>{value}</div></div>)}
        <div><small>Details</small><div className="wrap"><Adder onClick={() => setEditing("fields")}>Add a detail</Adder></div></div>
        <div><small>Note</small><div><Note key={entry.id} label="Note" value={entry.note} placeholder="Anything to remember" save={(note) => api(`/entries/${entry.id}`, "PATCH", { note })} /></div></div>
      </div>
      <aside>{near.length > 1 && <section><h2>Around it</h2><div className="near">{near.map((e) => <Link key={e.id} className={`c-${e.category}`} href={`/entry/?id=${e.id}`} aria-current={e.id === entry.id ? "true" : undefined}><small>{e.day !== entry.day ? dayMonth(e.day) : e.start_min !== null ? clock(e.start_min) : ""}</small><i /><span>{entryName(e)}</span></Link>)}</div><Link className="lk" href={`/?day=${entry.day}`}>See the whole day</Link></section>}</aside>
    </div>
    {editing && <EditEntry entry={entry} only={editing === "all" ? undefined : editing} close={() => setEditing(null)} />}
    {pinning && <Pin entry={entry} close={() => setPinning(false)} />}
  </>;
}
