"use client";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Planner } from "@/components/Planner";
import { useShell } from "@/components/Shell";
import { Reminders, TaskRow } from "@/components/Tasks";
import { Choice, count, Head, Problem } from "@/components/Views";
import { announceChange, api, useApi } from "@/lib/api";
import { isDay } from "@/lib/time";
import type { Suggestion, Task, TaskList } from "@/lib/types";

const FEW = 8;

export default function Todo() {
  const { toast, status } = useShell(), params = useSearchParams(), plan = params.get("plan"), opened = params.get("open");
  const [tab, setTab] = useState<"list" | "plan">(plan !== null ? "plan" : "list");
  const [category, setCategory] = useState(""), [text, setText] = useState(""), [history, setHistory] = useState(""), [busy, setBusy] = useState(false), [all, setAll] = useState(false);
  const { data, error } = useApi<TaskList>("/tasks");
  if (!data) return <Problem text={error} />;
  const { today } = data, open = data.open.filter((t) => !category || (t.category ?? "none") === category);
  const terms = history.toLowerCase().replace(/^(when did i (last )?|last )/, "").match(/\w+/g)?.filter((w) => !["the", "a", "my", "to"].includes(w)) ?? [];
  const done = data.done.filter((t) => terms.every((word) => `${t.title} ${t.note} ${t.done_day}`.toLowerCase().includes(word)));
  const now = open.filter((t) => t.day && t.day <= today), used = [...new Set(data.open.map((t) => t.category ?? "none"))];
  const groups: [string, Task[]][] = [["Today", now], ["Coming up", open.filter((t) => t.day && t.day > today)], ["No day yet", open.filter((t) => !t.day && !t.someday)], ["Someday", open.filter((t) => t.someday)]];
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      // The same rules as quick add, so "change bike oil on Sunday" gets its day.
      const { draft } = await api<Suggestion>("/drafts", "POST", { text: `to do: ${text.trim()}`.slice(0, 600) });
      await api("/tasks", "POST", draft.tasks.length ? draft.tasks : [{ title: text.trim() }]);
      setText("");
      announceChange();
    } catch (x) { toast({ text: (x as Error).message }); }
    setBusy(false);
  };
  return <>
    <Problem text={error} />
    <Head title="To-do" lead={`${count(now.length, "thing")} for today, ${data.open.filter((t) => !t.someday).length} open in all. Finished ones go into that day’s log.`}>
      {used.length > 1 && <select className="box" aria-label="Show one category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{status?.categories.filter((c) => used.includes(c.key)).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}{used.includes("none") && <option value="none">No category</option>}</select>}</Head>
    <Choice label="Show" className="tabs-phone" value={tab} change={setTab} options={[["list", "List"], ["plan", "Free time"]]} />
    <div className={`cols todo-cols phone-${tab}`}>
      <div className="list-side"><form className="addbar" onSubmit={add}><input aria-label="New to-do" value={text} maxLength={160} placeholder="Fix the gate on Sunday" onChange={(e) => setText(e.target.value)} /><button className="btn solid" disabled={!text.trim() || busy}>Add</button></form>
        <Reminders data={data} />
        <div className="tasks">{groups.map(([name, tasks]) => tasks.length > 0 && <section key={name}><h2>{name} <small>{tasks.length}</small></h2><ul>{tasks.map((t) => <TaskRow key={t.id} task={t} today={today} opened={t.id === opened} />)}</ul></section>)}
          {!open.length && <p className="dim">Nothing to do. Things you add here wait until you give them a day.</p>}
          {data.done.length > 0 && <section><h2>Done <small>{done.length}</small></h2>{data.done.length > FEW && <input className="box" type="search" aria-label="Search completions" placeholder="When did I last change the oil?" value={history} onChange={(e) => setHistory(e.target.value)} />}
            <ul>{(all || terms.length ? done : done.slice(0, FEW)).map((t) => <TaskRow key={t.id} task={t} today={today} />)}</ul>{!all && !terms.length && done.length > FEW && <button className="lk" onClick={() => setAll(true)}>Show {done.length - FEW} more</button>}</section>}</div></div>
      <Planner today={today} initial={isDay(plan) && plan >= today ? plan : undefined} />
    </div>
  </>;
}
