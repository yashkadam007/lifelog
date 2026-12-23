"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { Icon } from "@/components/Icon";
import { ChapterLines, count, Crumb, EntryRows, Head, Kind, People, Problem, Units } from "@/components/Views";
import { announceChange, api, useApi } from "@/lib/api";
import { awayText, dayMonthYear, hoursText } from "@/lib/time";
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
  return <Dialog title="Edit place" close={close} action={<button type="button" className="btn solid" disabled={!form.name.trim()} onClick={() => run(() => api(`/places/${place.id}`, "PUT", form))}>Save</button>}>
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
  const { place, today } = data, parent = data.around.at(-1);
  const amount = [data.visits > 0 && count(data.visits, "visit"), data.trips > 0 && count(data.trips, "trip"), data.days > 1 && `${data.days} days`, data.minutes > 0 && `${hoursText(data.minutes)} in all`].filter(Boolean).join(", ");
  return <>
    <Crumb href={parent ? `/place/?id=${parent.id}` : "/atlas/"}>{parent?.name ?? "Atlas"}</Crumb>
    <Head icon={data.children.length || !data.category ? <span className="ico plain"><Icon name="atlas" size={22} /></span> : <Kind of={data.category} size={22} />} title={place.name}
      lead={data.first_day && data.last_day ? `${amount}. ${data.first_day === data.last_day ? `There ${awayText(data.last_day, today)}` : `First here ${dayMonthYear(data.first_day)}, last ${awayText(data.last_day, today)}`}.` : "No visits yet."}><button className="btn" onClick={() => setEditing(true)}>Edit or merge</button></Head>
    {data.entries.length > 0 && <><h2>Every visit</h2><Units entries={data.entries} today={today} label="Visits" /></>}
    <div className="cols">
      <div>{data.entries.length ? <EntryRows entries={data.entries} today={today} /> : <p className="dim">Nothing logged here outside the trips.</p>}</div>
      <aside>
        {data.children.length > 0 && <section><h2>Inside {place.name}</h2><div className="mini">{data.children.map((c) => <Link key={c.place.id} href={`/place/?id=${c.place.id}`}><span>{c.place.name}</span><small>{[c.trips > 0 && count(c.trips, "trip"), c.visits > 0 && count(c.visits, "visit")].filter(Boolean).join(", ")}</small></Link>)}</div></section>}
        {data.chapters.length > 0 && <section><h2>Trips here</h2><ChapterLines chapters={data.chapters} today={today} /></section>}
        {data.foods.length > 0 && <section><h2>What you have here</h2><div className="mini">{data.foods.map(([name, n]) => <Link key={name} href={`/search/?q=${encodeURIComponent(name)}`}><span>{name}</span><small>{count(n, "time")}</small></Link>)}</div></section>}
        {data.people.length > 0 && <section><h2>Who you come with</h2><People names={data.people.slice(0, 12)} /></section>}
      </aside>
    </div>
    {editing && <EditPlace place={place} close={() => setEditing(false)} />}
  </>;
}
