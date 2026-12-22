"use client";
import Link from "next/link";
import { useState } from "react";
import { useShell } from "@/components/Shell";
import { Problem } from "@/components/Views";
import { useApi } from "@/lib/api";
import { awayText, daysBetween, entryName, hoursText } from "@/lib/time";
import type { PersonCard } from "@/lib/types";

const A_WHILE = 60;
export default function People() {
  const { status } = useShell();
  const [relation, setRelation] = useState<string | null>(null);
  const { data, error } = useApi<PersonCard[]>("/people");
  if (!data || !status) return <Problem text={error} />;
  const relations = [...new Set(data.map((c) => c.person.relation).filter(Boolean))].sort();
  const shown = data.filter((c) => !relation || c.person.relation === relation);
  const missed = data.filter((c) => c.last && c.times > 1 && daysBetween(c.last.day, status.today) > A_WHILE);
  return <>
    <Problem text={error} />
    <header className="head"><div><h1>People</h1><p className="lead">Everyone you’ve logged time with. Someone is added the first time you mention them.</p></div></header>
    {!data.length && <section className="panel empty"><strong>Nobody yet</strong><p>Say who you were with when you log something, like “dinner with Sam”.</p></section>}
    {relations.length > 0 && <div className="row"><button className="chip" aria-pressed={!relation} onClick={() => setRelation(null)}>All · {data.length}</button>{relations.map((r) => <button key={r} className="chip" aria-pressed={relation === r} onClick={() => setRelation(r)}>{r}</button>)}</div>}
    <div className="cards">{shown.map(({ person, times, minutes, last, often }) => <Link key={person.id} href={`/person/?id=${person.id}`} className="panel person-card"><i>{[...person.name][0]}</i><div><strong>{person.name}</strong>{person.relation && <small>{person.relation}</small>}
      <span>{minutes > 0 && `${hoursText(minutes)} together · `}{times} {times === 1 ? "time" : "times"}</span><small>Most often: {often.join(", ")}</small>{last && <small>Last: {awayText(last.day, status.today)}, {entryName(last)}</small>}</div></Link>)}</div>
    {missed.length > 0 && <section><h2 className="eyebrow">Haven’t seen in a while</h2><div className="row">{missed.map((c) => <Link key={c.person.id} className="chip" href={`/person/?id=${c.person.id}`}>{c.person.name} · {awayText(c.last!.day, status.today)}</Link>)}</div></section>}
  </>;
}
