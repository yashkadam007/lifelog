"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { useShell } from "@/components/Shell";
import { count, EntryList, PersonChip, Problem, Shares, Stat, TripList } from "@/components/Views";
import { announceChange, api, useApi } from "@/lib/api";
import { awayText, hoursText, periodName } from "@/lib/time";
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
  return <Dialog title="Edit person" close={close} action={<button type="button" className="primary" disabled={!form.name.trim()} onClick={() => run(() => api(`/people/${person.id}`, "PATCH", form))}>Save</button>}>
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
  const { kind } = useShell();
  const [editing, setEditing] = useState(false);
  const { data, error } = useApi<PersonDetail>(id ? `/people/${encodeURIComponent(id)}` : null);
  if (!data) return <Problem text={error ?? (id ? undefined : "Nobody by that name is in your log.")} />;
  const { person, months } = data, most = Math.max(1, ...months.map(([, n]) => n));
  return <>
    <p className="crumbs"><Link href="/people/">All people</Link></p>
    <header className="head"><div><h1>{person.name}</h1><span>{[person.relation, data.last_day && `last seen ${awayText(data.last_day, data.today)}`].filter(Boolean).join(" · ")}</span></div>
      <div className="head-tools"><button className="button" onClick={() => setEditing(true)}>Edit or merge</button></div></header>
    <div className="stats">{data.times > 0 || !data.trips ? <Stat value={data.times} label={data.times === 1 ? "time together" : "times together"} /> : <Stat value={data.trips} label={data.trips === 1 ? "trip together" : "trips together"} />}
      {data.minutes > 0 || !data.trips ? <Stat value={data.minutes ? hoursText(data.minutes) : "–"} label="together" /> : <Stat value={data.trip_days} label={data.trip_days === 1 ? "day on trips" : "days on trips"} />}<Stat value={data.first_day?.slice(0, 4) ?? "–"} label="first logged" /><Stat value={data.last_day ? awayText(data.last_day, data.today) : "–"} label="last time" /></div>
    <div className="columns">
      <div className="stack">
        <TripList chapters={data.chapters} title={data.trips ? `Trips together · ${count(data.trip_days, "day")}` : "Chapters together"} />
        {data.entries.length > 0 && <section className="panel"><h2>Times together, by month</h2><div className="bars low" role="img" aria-label={months.map(([m, n]) => `${periodName(m)} ${n}`).join(", ")}>{months.map(([m, n]) => <div key={m}><small>{n || ""}</small><i style={{ height: `${(n / most) * 100}%` }} /><small>{periodName(m)}</small></div>)}</div></section>}
        {data.entries.length > 0 && <EntryList entries={data.entries} few={15} />}
      </div>
      <aside>
        {person.note && <section className="panel"><h2>Note</h2><p className="prose">{person.note}</p></section>}
        {data.together.length > 0 && <section className="panel"><h2>What you do together</h2><Shares rows={data.together.map(([key, value]) => ({ key, name: kind(key), value }))} show={(n) => `${n}`} /></section>}
        {data.also.length > 0 && <section className="panel"><h2>Usually also there</h2><div className="row">{data.also.map(([name, n]) => <PersonChip key={name} name={name} count={n} />)}</div></section>}
        {data.places.length > 0 && <section className="panel"><h2>Places together</h2>{data.places.map(([name, n]) => <Link className="line" key={name} href={`/search/?q=${encodeURIComponent(`${person.name} at ${name}`)}`}><span>{name}</span><small>{n}</small></Link>)}</section>}
      </aside>
    </div>
    {editing && <EditPerson person={person} close={() => setEditing(false)} />}
  </>;
}
