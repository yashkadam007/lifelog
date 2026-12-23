"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { Avatar, ChapterLines, count, Crumb, EntryRows, Head, Mix, People, Problem, Units } from "@/components/Views";
import { announceChange, api, useApi } from "@/lib/api";
import { awayText, hoursText } from "@/lib/time";
import type { Person, PersonCard, PersonDetail } from "@/lib/types";

function EditPerson({ person, close }: { person: Person; close: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: person.name, relation: person.relation, note: person.note });
  const [error, setError] = useState("");
  const { data: everyone } = useApi<PersonCard[]>("/people");
  const run = async (work: () => Promise<Person>) => { try { const kept = await work(); router.replace(`/person/?id=${kept.id}`); announceChange(); close(); } catch (e) { setError((e as Error).message); } };
  const merge = (id: string) => {
    const other = everyone?.find((c) => c.person.id === id)?.person;
    if (other && window.confirm(`Merge ${person.name} into ${other.name}? Every entry with ${person.name} will say ${other.name}. This can’t be undone.`)) run(() => api(`/people/${person.id}/merge`, "POST", { into: id }));
  };
  return <Dialog title="Edit person" close={close} action={<button type="button" className="btn solid" disabled={!form.name.trim()} onClick={() => run(() => api(`/people/${person.id}`, "PATCH", form))}>Save</button>}>
    {error && <p className="notice" role="alert">{error}</p>}
    <div className="fields">
      <div className="field"><span>Name</span><input aria-label="Name" value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
      <div className="field"><span>Relation</span><input aria-label="Relation" value={form.relation} maxLength={60} placeholder="Friend, family, work" onChange={(e) => setForm({ ...form, relation: e.target.value })} /></div>
      <div className="field note"><span>Note</span><textarea aria-label="Note" rows={3} maxLength={2000} value={form.note} placeholder="Birthday, favourite food" onChange={(e) => setForm({ ...form, note: e.target.value })} /></div>
      <div className="field"><span>Same as</span><select aria-label="Merge with" value="" onChange={(e) => merge(e.target.value)}><option value="">Merge with another person</option>{everyone?.filter((c) => c.person.id !== person.id).map((c) => <option key={c.person.id} value={c.person.id}>{c.person.name}</option>)}</select></div>
    </div>
  </Dialog>;
}

export default function PersonPage() {
  const id = useSearchParams().get("id");
  const [editing, setEditing] = useState(false);
  const { data, error } = useApi<PersonDetail>(id ? `/people/${encodeURIComponent(id)}` : null);
  if (!data) return <Problem text={error ?? (id ? undefined : "Nobody by that name is in your log.")} />;
  const { person, today } = data;
  const facts = [person.relation, [data.minutes > 0 && `${hoursText(data.minutes)} together`, data.times > 0 && count(data.times, "time"), data.trip_days > 0 && count(data.trip_days, "trip day")].filter(Boolean).join(", "), data.last_day && `Last seen ${awayText(data.last_day, today)}`].filter(Boolean);
  const spent = data.entries.reduce<Record<string, number>>((sum, e) => ({ ...sum, [e.category]: (sum[e.category] ?? 0) + (e.minutes ?? 0) }), {});
  return <>
    <Crumb href="/people/">People</Crumb>
    <Head icon={<Avatar name={person.name} />} title={person.name} lead={facts.length ? `${facts.join(". ")}.` : undefined}><button className="btn" onClick={() => setEditing(true)}>Edit or merge</button></Head>
    {data.entries.length > 0 && <><h2>Every time together</h2><Units entries={data.entries} today={today} label="Times together" /></>}
    <div className="cols">
      <div>{data.entries.length ? <EntryRows entries={data.entries} today={today} /> : <p className="dim">Nothing logged together {data.trip_days > 0 ? "outside the trips" : "yet"}. Mention {person.name} in an entry and it will show here.</p>}</div>
      <aside>
        {person.note && <section><h2>Note</h2><p className="prose">{person.note}</p></section>}
        {data.chapters.length > 0 && <section><h2>Trips{data.trip_days > 0 && <small> {count(data.trip_days, "day")}</small>}</h2><ChapterLines chapters={data.chapters} today={today} /></section>}
        {Object.values(spent).some(Boolean) && <section><h2>What you do together</h2><Mix minutes={spent} /></section>}
        {data.places.length > 0 && <section><h2>Places</h2><div className="mini">{data.places.map(([name, n]) => <Link key={name} href={`/search/?q=${encodeURIComponent(`${person.name} at ${name}`)}`}><span>{name}</span><small>{count(n, "time")}</small></Link>)}</div></section>}
        {data.also.length > 0 && <section><h2>Usually also there</h2><People names={data.also} /></section>}
      </aside>
    </div>
    {editing && <EditPerson person={person} close={() => setEditing(false)} />}
  </>;
}
