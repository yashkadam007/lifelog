"use client";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { cap, Choice, count, Head, Kind, MonthDots, monthLetters, Problem } from "@/components/Views";
import { useApi } from "@/lib/api";
import { awayText, daysBetween, monthOf } from "@/lib/time";
import type { Atlas, PlaceCard } from "@/lib/types";

const A_WHILE = 150, NEW = 90;
const facts = (c: PlaceCard) => [c.trips > 0 && count(c.trips, "trip"), c.visits > 0 && count(c.visits, "visit"), c.days > 1 && `${c.days} days`].filter(Boolean).join(", ");

function Place({ card, all, depth, today }: { card: PlaceCard; all: PlaceCard[]; depth: number; today: string }) {
  const inside = all.filter((c) => c.place.parent_id === card.place.id), first = card.first_day!, last = card.last_day!, old = card.visits + card.trips > 1 && daysBetween(last, today) > A_WHILE;
  return <><Link className={`pr ${depth ? `kid c-${card.category ?? "other"}` : "top1"} deep${Math.min(depth, 3)}`} href={`/place/?id=${card.place.id}`}>
    {inside.length || !card.category ? <span className="ico plain"><Icon name="atlas" size={depth ? 16 : 18} /></span> : <Kind of={card.category} />}
    <span><strong>{card.place.name}</strong><small>{facts(card)}</small></span><MonthDots months={card.months} label="Days there" />
    <span><small className={old ? "nudge" : ""}>{cap(awayText(last, today))}</small>{daysBetween(first, today) < NEW && first !== last && <small>New in {monthOf(first, today)}</small>}</span></Link>
    {inside.map((c) => <Place key={c.place.id} card={c} all={all} depth={depth + 1} today={today} />)}</>;
}

export default function AtlasPage() {
  const [tab, setTab] = useState<"places" | "food">("places");
  const { data, error } = useApi<Atlas>("/atlas");
  if (!data) return <Problem text={error} />;
  const { today, places, foods } = data, here = new Set(places.map((c) => c.place.id)), most = Math.max(1, ...foods.map((f) => f.times));
  return <>
    <Problem text={error} />
    <Head title="Atlas" lead="Where you’ve been and what you ate."><Choice label="Show" value={tab} change={setTab} options={[["places", `Places, ${places.length}`], ["food", `Food, ${foods.length}`]]} /></Head>
    {tab === "places" ? !places.length ? <p className="dim">No places yet. Say where you were, like “lunch at Corner Cafe, Pune”, or log a trip. The city collects everything inside it.</p> : <div className="ppl">
      <div className="pr hd"><span /><span>Place</span>{monthLetters(places[0].months)}<span>Last there</span></div>
      {places.filter((c) => !c.place.parent_id || !here.has(c.place.parent_id)).map((c) => <section className="region" key={c.place.id}><Place card={c} all={places} depth={0} today={today} /></section>)}</div>
    : !foods.length ? <p className="dim">No food yet. Say what you had, like “lunch at Corner Cafe, had the soup”.</p>
    : foods.map((f) => <Link key={f.name} className="fd" href={`/search/?q=${encodeURIComponent(f.name)}`}><Kind of={f.last.category} /><strong>{f.name}</strong><span className="meter"><i style={{ width: `${(f.times / most) * 78}%` }} />{f.times}</span><small>{f.usual && `${f.times > 1 ? "Mostly " : ""}${f.usual}, `}{awayText(f.last.day, today)}</small></Link>)}
  </>;
}
