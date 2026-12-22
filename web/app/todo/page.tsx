"use client";
import { useState } from "react";
import { useShell } from "@/components/Shell";
import { TaskRow } from "@/components/Tasks";
import { Problem } from "@/components/Views";
import { announceChange, api, useApi } from "@/lib/api";
import type { Suggestion, Task, TaskList } from "@/lib/types";

export default function Todo() {
  const { toast } = useShell();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const { data, error } = useApi<TaskList>("/tasks");
  if (!data) return <Problem text={error} />;
  const { today } = data;
  const groups: [string, Task[]][] = [
    ["Today", data.open.filter((t) => t.day && t.day <= today)],
    ["Coming up", data.open.filter((t) => t.day && t.day > today)],
    ["No day yet", data.open.filter((t) => !t.day)],
  ];
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      // The same rules as quick add, so "change bike oil on Sunday" gets its day.
      const { draft } = await api<Suggestion>("/drafts", "POST", { text: `to do: ${text.trim()}`.slice(0, 600) });
      await api("/tasks", "POST", draft.tasks.length ? draft.tasks : [{ title: text.trim() }]);
      setText(""); announceChange();
    } catch (x) { toast({ text: (x as Error).message }); }
    setBusy(false);
  };
  return <>
    <Problem text={error} />
    <header className="head"><div><h1>To-do</h1><p className="lead">Jot it down now and pick a day when you have time. Ticking it off adds it to that day’s log.</p></div></header>
    <form className="ask todo-add" onSubmit={add}><input aria-label="New to-do" value={text} maxLength={160} placeholder="Change bike oil on Sunday" onChange={(e) => setText(e.target.value)} /><button className="primary" disabled={!text.trim() || busy}>Add</button></form>
    {!data.open.length && <section className="panel empty"><strong>Nothing to do</strong><p>Things you add here wait until you give them a day.</p></section>}
    {groups.map(([name, tasks]) => tasks.length > 0 && <section key={name}><h2 className="eyebrow">{name} · {tasks.length}</h2><div className="panel tasks">{tasks.map((t) => <TaskRow key={t.id} task={t} today={today} showDay={name !== "Today" || t.day !== today} />)}</div></section>)}
    {data.done.length > 0 && <section><h2 className="eyebrow">Done lately</h2><div className="panel tasks">{data.done.map((t) => <TaskRow key={t.id} task={t} today={today} />)}</div></section>}
  </>;
}
