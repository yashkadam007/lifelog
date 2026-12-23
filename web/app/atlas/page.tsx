"use client";
import Link from "next/link";
import { useState } from "react";
import { count, Problem } from "@/components/Views";
import { useApi } from "@/lib/api";
import { awayText, daysBetween, km } from "@/lib/time";
import type { Atlas, PlaceCard } from "@/lib/types";

const placeFacts = (c: PlaceCard) => [c.trips > 0 && count(c.trips, "trip"), c.visits > 0 && count(c.visits, "visit"), c.days > 1 && `${c.days} days`, c.run_km > 0 && `${km(c.run_km)} run`].filter(Boolean).join(" · ");
const A_WHILE = 180;

function Branch({ card, all, today }: { card: PlaceCard; all: PlaceCard[]; today: string }) {
  const inside = all.filter((c) => c.place.parent_id === card.place.id);
  return <li><Link href={`/place/?id=${card.place.id}`}><div><strong>{card.place.name}</strong><small>{placeFacts(card)}</small></div><small>{awayText(card.last_day!, today)}</small></Link>
    {inside.length > 0 && <ul>{inside.map((c) => <Branch key={c.place.id} card={c} all={all} today={today} />)}</ul>}</li>;
}

export default function AtlasPage() {
  const [tab, setTab] = useState<"places" | "food">("places");
  const { data, error } = useApi<Atlas>("/atlas");
  if (!data) return <Problem text={error} />;
  const { today, places, foods } = data, here = new Set(places.map((c) => c.place.id));
  const roots = places.filter((c) => !c.place.parent_id || !here.has(c.place.parent_id));
  const missed = places.filter((c) => c.visits + c.trips > 1 && daysBetween(c.last_day!, today) > A_WHILE).slice(0, 8);
  return <>
    <Problem text={error} />
    <header className="head"><div><h1>Atlas</h1><p className="lead">Everywhere you’ve been and what you ate.</p></div>
      <div className="head-tools"><div className="tabs">{([["places", `Places · ${places.length}`], ["food", `Food · ${foods.length}`]] as const).map(([key, name]) => <button key={key} aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key)}>{name}</button>)}</div></div></header>
    {tab === "places" ? <>
      {!places.length && <section className="panel empty"><strong>No places yet</strong><p>Say where you were, like “lunch at Corner Cafe, Pune”, or log a trip. The city collects everything inside it.</p></section>}
      {places.length > 0 && <ul className="panel tree">{roots.map((c) => <Branch key={c.place.id} card={c} all={places} today={today} />)}</ul>}
      {missed.length > 0 && <section><h2 className="eyebrow">Haven’t been back in a while</h2><div className="row">{missed.map((c) => <Link key={c.place.id} className="chip" href={`/place/?id=${c.place.id}`}>{c.place.name} · {awayText(c.last_day!, today)}</Link>)}</div></section>}
    </> : <>
      {!foods.length && <section className="panel empty"><strong>No food yet</strong><p>Say what you had, like “lunch at Corner Cafe, had the soup”.</p></section>}
      {foods.length > 0 && <div className="panel list">{foods.map((f) => <Link key={f.name} href={`/search/?q=${encodeURIComponent(f.name)}`}><div><strong>{f.name}</strong><small>{f.last.place ? `last at ${f.last.place.name}, ` : "last "}{awayText(f.last.day, today)}</small></div><b>{f.times}×</b></Link>)}</div>}
    </>}
  </>;
}
