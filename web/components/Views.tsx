"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { announceChange, api } from "@/lib/api";
import { lanes } from "@/lib/lanes";
import { addDays, addMonths, awayText, daysBetween, dayMonth, duration, entryName, hoursText, isDay, km, longDay, mondayOf, monthOf, periodName, weekdayDay, weekdayShort } from "@/lib/time";
import type { Chapter, Entry, Months, RangeView } from "@/lib/types";
import { Icon, type IconName } from "./Icon";
import { useShell } from "./Shell";

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
export const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const vars = (values: Record<string, string>) => values as CSSProperties;

export function Problem({ text }: { text?: string }) {
  return text ? <p className="notice" role="alert">{text}</p> : null;
}

export function Head({ title, lead, icon, children }: { title: ReactNode; lead?: ReactNode; icon?: ReactNode; children?: ReactNode }) {
  const words = <div><h1>{title}</h1>{lead && <p>{lead}</p>}</div>;
  return <header className="top">{icon ? <div className="pagehead">{icon}{words}</div> : words}{children && <div className={icon ? "tools keepline" : "tools"}>{children}</div>}</header>;
}

export function Crumb({ href, children }: { href: string; children: ReactNode }) {
  return <Link className="crumb" href={href}><Icon name="back" size={14} />{children}</Link>;
}

/** One of a few, all visible. */
export function Choice<T extends string>({ label, value, options, change, className = "" }: { label: string; value: T | null; options: readonly (readonly [T, string])[]; change: (value: T) => void; className?: string }) {
  return <div className={`seg ${className}`} role="group" aria-label={label}>{options.map(([key, name]) => <button type="button" key={key} aria-pressed={value === key} onClick={() => change(key)}>{name}</button>)}</div>;
}

export function ViewTabs({ here, day }: { here: "day" | "week" | "month"; day: string }) {
  const tabs = [["day", `/?day=${day}`, "Day"], ["week", `/week/?day=${day}`, "Week"], ["month", `/month/?day=${day}`, "Month"]] as const;
  return <div className="seg" role="group" aria-label="View">{tabs.map(([key, href, name]) => <Link key={key} href={href} aria-current={here === key ? "page" : undefined}>{name}</Link>)}</div>;
}

export function PickDate({ value, change, label = "Pick a date" }: { value: string; change: (day: string) => void; label?: string }) {
  return <label className="btn jump" title={label}><Icon name="calendar" /><input type="date" aria-label={label} min="1900-01-01" max="2200-12-31" value={value} onChange={(e) => e.target.validity.valid && isDay(e.target.value) && change(e.target.value)} /></label>;
}

/** The less common things to do with a page. Any click closes it. */
export function Menu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const shut = () => setOpen(false), key = (e: KeyboardEvent) => e.key === "Escape" && shut();
    document.addEventListener("click", shut);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("click", shut); document.removeEventListener("keydown", key); };
  }, [open]);
  return <div className="menu"><button type="button" className="btn" aria-label="More actions" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="more" /></button>{open && <div>{children}</div>}</div>;
}

export function Kind({ of, size = 16, className = "" }: { of: string; size?: number; className?: string }) {
  const { icon } = useShell();
  return <span className={`ico c-${of} ${className}`}><Icon name={icon(of)} size={size} /></span>;
}

/* People keep one colour everywhere. It comes from the name, so nothing has to be stored. */
const PAINTS = ["#2f5fd0", "#7a4fd6", "#a84b0b", "#0f7a70", "#a03672", "#80560a", "#3a7320", "#b3372a", "#1f6a94", "#5a4fa8"];
export const paint = (name: string) => PAINTS[[...name.toLowerCase()].reduce((sum, c) => (sum * 31 + c.codePointAt(0)!) % 9973, 7) % PAINTS.length];
export function Avatar({ name, className = "" }: { name: string; className?: string }) {
  return <i className={`av ${className}`} style={vars({ "--p": paint(name) })} aria-hidden="true">{[...name][0]}</i>;
}
export function People({ names, children }: { names: (string | [string, number])[]; children?: ReactNode }) {
  return <div className="with">{names.map((item) => {
    const [name, n] = typeof item === "string" ? [item, 0] : item;
    return <Link key={name} className="who" href={`/person/?id=${encodeURIComponent(name)}`}><Avatar name={name} />{name}{n > 1 && <small>{n}</small>}</Link>;
  })}{children}</div>;
}

/** A dot for each month, larger for more days. */
export function MonthDots({ months, label }: { months: Months; label: string }) {
  return <span className="ms" role="img" aria-label={`${label}, by month: ${months.map(([m, n]) => `${periodName(m)} ${n}`).join(", ")}`}>
    {months.map(([m, n]) => { const size = Math.min(22, 7 + n * 2); return n ? <i key={m} style={{ width: size, height: size }} /> : <i key={m} className="no" />; })}</span>;
}
export const monthLetters = (months: Months) => <span className="ms names" aria-hidden="true">{months.map(([m]) => <span key={m}>{periodName(m)[0]}</span>)}</span>;

const CROWDED = 60;
/** A square for each entry, by month, or by year when they go back further. Crowded ones become bars. */
export function Units({ entries, today, label }: { entries: Entry[]; today: string; label: string }) {
  if (!entries.length) return null;
  const oldest = entries.reduce((a, e) => e.day < a ? e.day : a, today), newest = entries.reduce((a, e) => e.day > a ? e.day : a, today);
  const byYear = oldest < addMonths(today, -11);
  const keys = byYear ? Array.from({ length: Number(newest.slice(0, 4)) - Number(oldest.slice(0, 4)) + 1 }, (_, i) => `${Number(oldest.slice(0, 4)) + i}`)
    : Array.from({ length: 12 }, (_, i) => addMonths(newest, i - 11).slice(0, 7));
  const groups = keys.map((key) => ({ key, list: entries.filter((e) => e.day.startsWith(key)).sort((a, b) => a.day < b.day ? -1 : 1) }));
  const most = Math.max(...groups.map((g) => g.list.length)), crowded = most > CROWDED;
  return <div className={`units ${byYear ? "years" : ""}`} role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${keys.length}, minmax(0, 1fr))` }}>{groups.map(({ key, list }) => <div key={key}>
    {crowded ? <span className="tall"><b>{list.length || ""}</b><i style={{ height: (list.length / most) * 90 }} /></span>
      : <span>{list.map((e) => <Link key={e.id} className={`c-${e.category}`} href={`/entry/?id=${e.id}`} title={`${entryName(e)}, ${dayMonth(e.day)}`} aria-label={`${entryName(e)}, ${dayMonth(e.day)}`} />)}</span>}
    <small>{byYear ? key : periodName(key)[0]}</small></div>)}</div>;
}

export const measure = (e: Entry) => e.distance_km ? km(e.distance_km) : e.minutes ? duration(e.minutes) : "";
/** Entries as rows, newest first, under a heading for each month. */
export function EntryRows({ entries, today, few = 12 }: { entries: Entry[]; today: string; few?: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? entries : entries.slice(0, few);
  return <div className="lst">{shown.map((e, i) => {
    const sub = [e.status !== "happened" && cap(e.status), e.people.length && `with ${e.people.join(", ")}`, e.foods.join(", ")].filter(Boolean).join(" · ");
    return <div key={e.id}>{(i === 0 || shown[i - 1].day.slice(0, 7) !== e.day.slice(0, 7)) && <h3>{monthOf(e.day, today)}</h3>}
      <Link className="ro" href={`/entry/?id=${e.id}`}><small>{weekdayDay(e.day)}</small><Kind of={e.category} /><span><strong>{e.starred && "★ "}{entryName(e)}</strong>{sub && <small>{sub}</small>}</span><small>{measure(e)}</small></Link></div>;
  })}{entries.length > few && <button className="lk" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${entries.length - few} more`}</button>}</div>;
}

/** Shares of one bar, with a key. `whole` is what a full bar stands for. */
export function Mix({ minutes, whole }: { minutes: Record<string, number>; whole?: number }) {
  const { kind } = useShell();
  const rows = Object.entries(minutes).filter(([, m]) => m > 0).sort((a, b) => b[1] - a[1]), total = Math.max(whole ?? 0, rows.reduce((n, [, m]) => n + m, 0));
  if (!rows.length) return null;
  return <><div className="stack" aria-hidden="true">{rows.map(([key, m]) => <i key={key} className={`c-${key}`} style={{ width: `${(m / total) * 100}%` }} />)}</div>
    <div className="key">{rows.map(([key, m]) => <div key={key} className={`c-${key}`}><i /><span>{kind(key)}</span><span>{hoursText(m)}</span></div>)}</div></>;
}

export function ChapterLines({ chapters, today }: { chapters: Chapter[]; today: string }) {
  return <div className="mini">{chapters.map((c) => <Link key={c.id} href={`/chapter/?id=${c.id}`}><span>{c.title}</span><small>{c.start_day > today ? awayText(c.start_day, today) : monthOf(c.start_day, today)}</small></Link>)}</div>;
}

const GROUPS: ((c: Chapter) => boolean)[] = [(c) => !c.parent_id && (c.type === "trip" || c.type === "home"), (c) => !!c.parent_id, (c) => !c.parent_id && c.type === "project", (c) => !c.parent_id && c.type === "habit"];
/** Chapters laid along some days. Two that meet on a day share it, half each. */
export function bands(chapters: Chapter[], from: string, days: number) {
  let row = 0;
  return GROUPS.flatMap((belongs) => {
    const group = chapters.filter(belongs);
    const placed = lanes(group.map((c) => {
      const others = group.filter((o) => o !== c && o.start_day !== c.start_day);
      const start = daysBetween(from, c.start_day) + (others.some((o) => o.end_day === c.start_day) ? .5 : 0);
      const end = c.end_day ? daysBetween(from, c.end_day) + (others.some((o) => o.start_day === c.end_day) && c.end_day !== c.start_day ? .5 : 1) : Infinity;
      return { c, before: start < 0, after: end > days, start: Math.max(0, start), end: Math.min(days, end) };
    }).filter((b) => b.end > b.start), (b) => b.start, (b) => b.end);
    const top = row;
    row += Math.max(0, ...placed.map((p) => p.lane + 1));
    return placed.map(({ item, lane }) => ({ ...item, row: top + lane }));
  });
}
export function Bands({ chapters, from, days, className = "", top = 0, height = 26 }: { chapters: Chapter[]; from: string; days: number; className?: string; top?: number; height?: number }) {
  return <>{bands(chapters, from, days).map(({ c, before, after, start, end, row }) => <Link key={c.id} href={`/chapter/?id=${c.id}`} title={c.title}
    className={`band t-${c.type} ${c.parent_id ? "inner" : ""} ${before ? "cutl" : ""} ${after ? "cutr" : ""} ${className}`} style={{ top: top + row * height, left: `${(start / days) * 100}%`, width: `calc(${((end - start) / days) * 100}% - 2px)` }}>{c.title}</Link>)}</>;
}

/** Days to pick from, how full each one was, and the chapters running through them. */
export function Rail({ from, days, view, selected, today, step }: { from: string; days: number; view?: RangeView; selected?: string; today: string; step: (count: number) => string }) {
  const chapters = view?.chapters ?? [], rows = Math.max(0, ...bands(chapters, from, days).map((b) => b.row + 1));
  return <div className="rail">
    <Link href={step(-1)} scroll={false} aria-label="Earlier"><Icon name="back" /></Link>
    <div><div className="days" style={vars({ "--n": `${days}` })}>{Array.from({ length: days }, (_, i) => addDays(from, i)).map((d) => {
      const spent = Object.entries(view?.days[d] ?? {}), total = spent.reduce((n, [, m]) => n + m, 0);
      return <Link key={d} href={`/?day=${d}`} scroll={false} className={d === today ? "today" : ""} aria-current={d === selected ? "date" : undefined} aria-label={`${longDay(d)}, ${total ? `${hoursText(total)} logged` : view?.days[d] ? "logged" : "nothing logged"}`}>
        <small>{weekdayShort(d)}</small><b>{Number(d.slice(8))}</b><span className="fill">{total ? spent.map(([key, m]) => <i key={key} className={`c-${key}`} style={{ width: `${(m / Math.max(480, total)) * 100}%` }} />) : view?.days[d] && <i className="some" />}</span></Link>;
    })}</div><div className="bands" style={{ height: rows * 26 }}><Bands chapters={chapters} from={from} days={days} /></div></div>
    <Link href={step(1)} scroll={false} aria-label="Later"><Icon name="forward" /></Link>
  </div>;
}
export const weekStep = (path: string, day: string) => (n: number) => `${path}?day=${addDays(path === "/" ? day : mondayOf(day), 7 * n)}`;

/** A note that saves itself a moment after typing stops, or on the way out. */
export function Note({ label, value, placeholder, save, children }: { label: string; value: string; placeholder: string; save: (text: string) => Promise<unknown>; children?: ReactNode }) {
  const { toast } = useShell();
  const [text, setText] = useState<string>();
  const [state, setState] = useState("");
  const waiting = useRef<string>(undefined), timer = useRef<ReturnType<typeof setTimeout>>(undefined), keep = useRef(save);
  keep.current = save;
  const flush = async () => {
    clearTimeout(timer.current);
    const next = waiting.current;
    if (next === undefined) return;
    waiting.current = undefined;
    try { await keep.current(next); announceChange(); setState("Saved"); } catch (e) { waiting.current ??= next; setState("Not saved yet"); toast({ text: (e as Error).message }); }
  };
  const last = useRef(flush);
  last.current = flush;
  useEffect(() => { const leave = () => void last.current(); window.addEventListener("pagehide", leave); return () => { window.removeEventListener("pagehide", leave); leave(); }; }, []);
  return <>{children}<textarea aria-label={label} maxLength={5000} placeholder={placeholder} value={text ?? value} onBlur={flush}
    onChange={(e) => { setText(e.target.value); waiting.current = e.target.value; setState(""); clearTimeout(timer.current); timer.current = setTimeout(flush, 900); }} /><small className="saved" role="status">{state}</small></>;
}

export function Adder({ icon = "plus", children, onClick }: { icon?: IconName; children: ReactNode; onClick: () => void }) {
  return <button type="button" className="chip off" onClick={onClick}><Icon name={icon} size={13} />{children}</button>;
}

/** Change something, tell every open view, and say so if it fails. */
export function useAct() {
  const { toast } = useShell();
  return async (work: () => Promise<unknown>) => { try { await work(); announceChange(); return true; } catch (e) { toast({ text: (e as Error).message }); return false; } };
}
/** Change an entry with a way back that refuses to overwrite a later edit. */
export function useEntryChange() {
  const { toast } = useShell(), act = useAct();
  return (entry: Entry, next: Partial<Entry>, text: string) => act(async () => {
    const before = Object.fromEntries(Object.keys(next).map((key) => [key, entry[key as keyof Entry]]));
    const updated = await api<Entry>(`/entries/${entry.id}`, "PATCH", { ...next, expected: entry.updated_at });
    toast({ text, undo: async () => { await api(`/entries/${entry.id}`, "PATCH", { ...before, expected: updated.updated_at }); announceChange(); } });
  });
}
