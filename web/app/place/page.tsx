"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { count, EntryList, PersonChip, Problem, Stat, TripList } from "@/components/Views";
import { announceChange, api, useApi } from "@/lib/api";
import { awayText, dayMonthYear, hoursText, km } from "@/lib/time";
import type { Atlas, Place, PlaceDetail } from "@/lib/types";

function EditPlace({ place, close }: { place: Place; close: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: place.name, inside: place.path.slice(1).join(", ") });
  const [error, setError] = useState("");
  const { data } = useApi<Atlas>("/atlas");
  const run = async (work: () => Promise<Place>) => { try { const kept = await work(); router.replace(`/place/?id=${kept.id}`); announceChange(); close(); } catch (e) { setError((e as Error).message); } };
  const merge = (id: string) => {
    const other = data?.places.find((c) => c.place.id === id)?.place;
    if (other && window.confirm(`Merge ${place.name} into ${other.path.join(", ")}? Every visit moves there. This can’t be undone.`)) run(() => api(`/places/${place.id}/merge`, "POST", { into: id }));
  };
  return <Dialog title="Edit place" close={close} action={<button type="button" className="primary" disabled={!form.name.trim()} onClick={() => run(() => api(`/places/${place.id}`, "PUT", form))}>Save</button>}>
    {error && <p className="notice" role="alert">{error}</p>}
    <div className="fields">
      <div className="field"><span>Name</span><input aria-label="Name" value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
      <div className="field"><span>Inside</span><input aria-label="Inside" value={form.inside} maxLength={160} placeholder="City, country" onChange={(e) => setForm({ ...form, inside: e.target.value })} /></div>
      <div className="field"><span>Same as</span><select aria-label="Merge with" value="" onChange={(e) => merge(e.target.value)}><option value="">Merge with another place</option>{data?.places.filter((c) => c.place.id !== place.id).map((c) => <option key={c.place.id} value={c.place.id}>{c.place.path.join(", ")}</option>)}</select></div>
    </div>
    <p className="hint">Visits here also count towards every place it’s inside.</p>
  </Dialog>;
}

export default function PlacePage() {
  const id = useSearchParams().get("id");
  const [editing, setEditing] = useState(false);
  const { data, error } = useApi<PlaceDetail>(id ? `/places/${encodeURIComponent(id)}` : null);
  if (!data) return <Problem text={error ?? (id ? undefined : "That place isn’t in your log.")} />;
  const { place, today } = data;
  return <>
    <p className="crumbs"><Link href="/atlas/">Atlas</Link>{data.around.map((p) => <span key={p.id}> › <Link href={`/place/?id=${p.id}`}>{p.name}</Link></span>)}</p>
    <header className="head"><div><h1>{place.name}</h1><span>{data.last_day ? `last visit ${awayText(data.last_day, today)}` : "No visits yet"}</span></div><div className="head-tools"><button className="button" onClick={() => setEditing(true)}>Edit or merge</button></div></header>
    <div className="stats">{data.visits > 0 || !data.trips ? <Stat value={data.visits} label={data.visits === 1 ? "visit" : "visits"} /> : <Stat value={data.trips} label={data.trips === 1 ? "trip" : "trips"} />}<Stat value={data.minutes ? hoursText(data.minutes) : "–"} label="in total" /><Stat value={data.run_km ? km(data.run_km) : data.days} label={data.run_km ? "run" : data.days === 1 ? "day" : "days"} /><Stat value={data.first_day?.slice(0, 4) ?? "–"} label={data.first_day ? `first visit, ${dayMonthYear(data.first_day).replace(/ \d{4}$/, "")}` : "first visit"} /></div>
    <div className="columns">
      <div className="stack"><TripList chapters={data.chapters} title={data.trips ? `Trips here · ${data.trips}` : "Trips here"} />{data.entries.length > 0 && <EntryList entries={data.entries} few={20} />}</div>
      <aside>
        {data.children.length > 0 && <section className="panel"><h2>Inside {place.name}</h2>{data.children.map((c) => <Link className="line" key={c.place.id} href={`/place/?id=${c.place.id}`}><span>{c.place.name}</span><small>{[c.trips > 0 && count(c.trips, "trip"), c.visits > 0 && count(c.visits, "visit")].filter(Boolean).join(" · ")}</small></Link>)}</section>}
        {data.foods.length > 0 && <section className="panel"><h2>What you have here</h2>{data.foods.map(([name, n]) => <Link className="line" key={name} href={`/search/?q=${encodeURIComponent(name)}`}><span>{name}</span><small>{n}×</small></Link>)}</section>}
        {data.people.length > 0 && <section className="panel"><h2>Who you come with</h2><div className="row">{data.people.slice(0, 12).map(([name, n]) => <PersonChip key={name} name={name} count={n} />)}</div></section>}
      </aside>
    </div>
    {editing && <EditPlace place={place} close={() => setEditing(false)} />}
  </>;
}
