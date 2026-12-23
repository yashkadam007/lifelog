"use client";
import Link from "next/link";
import { useState } from "react";
import { useShell } from "@/components/Shell";
import { Avatar, cap, count, Head, MonthDots, monthLetters, paint, Problem } from "@/components/Views";
import { useApi } from "@/lib/api";
import { awayText, daysBetween, entryName, hoursText } from "@/lib/time";
import type { PersonCard } from "@/lib/types";

const A_WHILE = 60;
/** Time together, trips apart from hours. Someone only on a trip still to come has neither yet. */
const facts = ({ person, times, minutes, trip_days }: PersonCard) => [person.relation, [minutes > 0 ? `${hoursText(minutes)} together` : times > 0 && count(times, "time"), trip_days > 0 && count(trip_days, "trip day")].filter(Boolean).join(", ") || "Not logged together yet"].filter(Boolean).join(" · ");
const lastSeen = ({ last, last_day, chapters }: PersonCard) => last && last.day === last_day ? entryName(last) : chapters.find((c) => (c.type === "trip" || c.type === "home") && c.start_day <= last_day!)?.title;

export default function People() {
  const { status } = useShell(), [relation, setRelation] = useState<string | null>(null);
  const { data, error } = useApi<PersonCard[]>("/people");
  if (!data || !status) return <Problem text={error} />;
  const { today } = status, relations = [...new Set(data.map((c) => c.person.relation).filter(Boolean))].sort(), shown = data.filter((c) => !relation || c.person.relation === relation);
  return <>
    <Problem text={error} />
    <Head title="People" lead="Mention someone when you log and they show up here." />
    {relations.length > 1 && <div className="wrap filters"><button className="chip" aria-pressed={!relation} onClick={() => setRelation(null)}>Everyone</button>{relations.map((r) => <button key={r} className="chip" aria-pressed={relation === r} onClick={() => setRelation(r)}>{r}</button>)}</div>}
    {!data.length ? <p className="dim">Nobody yet. Say who you were with when you log something, like “dinner with Sam”.</p> : <div className="ppl">
      <div className="pr hd"><span /><span>Name</span>{monthLetters(data[0].months)}<span>Last and next</span></div>
      {shown.map((card) => {
        const { person, last_day, chapters } = card, next = chapters.filter((c) => c.start_day > today).at(-1), old = last_day && card.times + card.trips > 1 && daysBetween(last_day, today) > A_WHILE;
        return <Link key={person.id} className="pr" href={`/person/?id=${person.id}`} style={{ "--p": paint(person.name) } as React.CSSProperties}><Avatar name={person.name} className="big" /><span><strong>{person.name}</strong><small>{facts(card)}</small></span><MonthDots months={card.months} label="Days together" />
          <span>{last_day && <small className={old ? "nudge" : ""}>{cap(awayText(last_day, today))}, {lastSeen(card)}</small>}{next && <small>{cap(awayText(next.start_day, today))}, {next.title}</small>}</span></Link>;
      })}</div>}
  </>;
}
