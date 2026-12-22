"use client";
import { useEffect, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { useShell } from "@/components/Shell";
import { Problem } from "@/components/Views";
import { announceChange, api, lockedEvent, useApi } from "@/lib/api";
import { dayMonthYear, daysBetween, entryName, fromInput, shortDay, toInput } from "@/lib/time";
import { readTheme, setTheme, type Theme } from "@/lib/theme";
import type { AppStatus, CategoryInfo, Entry } from "@/lib/types";

const ago = (stamp: string) => {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(`${stamp}Z`).getTime()) / 6e4));
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : minutes < 2880 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} days ago`;
};

function Appearance() {
  const [theme, choose] = useState<Theme | null>(null);
  useEffect(() => choose(readTheme()), []);
  return <div><div><strong>Appearance</strong><small>{theme === "system" ? "Follows this device." : "Set on this device only."}</small></div>
    <div className="row">{(["system", "light", "dark"] as Theme[]).map((t) => <button key={t} className="chip" aria-pressed={theme === t} onClick={() => { setTheme(t); choose(t); }}>{{ system: "Auto", light: "Light", dark: "Dark" }[t]}</button>)}</div></div>;
}

const COLOURS = ["blue", "orange", "teal", "violet", "pink", "green", "red", "yellow", "grey"];

function EditCategory({ category, close }: { category?: CategoryInfo; close: () => void }) {
  const [form, setForm] = useState({ name: category?.name ?? "", colour: category?.colour ?? "green", words: category?.words ?? "" });
  const [error, setError] = useState("");
  const run = async (work: () => Promise<unknown>) => { try { await work(); announceChange(); close(); } catch (e) { setError((e as Error).message); } };
  const fixed = category && ["exercise", "other"].includes(category.key);
  return <Dialog title={category ? "Edit category" : "New category"} close={close} action={<button type="button" className="primary" disabled={!form.name.trim()} onClick={() => run(() => api(category ? `/categories/${category.key}` : "/categories", category ? "PUT" : "POST", form))}>Save</button>}>
    {error && <p className="notice" role="alert">{error}</p>}
    <div className="fields">
      <div className="field"><span>Name</span><input aria-label="Name" value={form.name} maxLength={40} placeholder="Photography" onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
      <div className="field"><span>Colour</span><div className="row">{COLOURS.map((c) => <button type="button" key={c} className={`swatch tone-${c}`} aria-label={c} aria-pressed={form.colour === c} onClick={() => setForm({ ...form, colour: c })} />)}</div></div>
      <div className="field note"><span>Words</span><textarea aria-label="Words" rows={3} maxLength={1000} value={form.words} placeholder="camera photos shoot" onChange={(e) => setForm({ ...form, words: e.target.value })} /></div>
    </div>
    <p className="hint">Quick add uses these words to pick this category. {category ? "Renaming it changes how every past entry shows too." : ""}</p>
    {category && !fixed && <button type="button" className="link danger" onClick={() => window.confirm(`Delete ${category.name}? Its entries move to the last category, and that can’t be undone.`) && run(() => api(`/categories/${category.key}`, "DELETE"))}>Delete this category</button>}
  </Dialog>;
}

function SetPasscode({ on, close }: { on: boolean; close: () => void }) {
  const { toast } = useShell();
  const [form, setForm] = useState({ current: "", new: "", again: "" });
  const [error, setError] = useState("");
  const save = async (next: string | null) => {
    if (next !== null && next !== form.again) { setError("The two new passcodes don’t match."); return; }
    try { await api("/passcode", "PUT", { current: form.current, new: next }); announceChange(); close(); toast({ text: next === null ? "The lock is off" : "The lock is on" }); } catch (e) { setError((e as Error).message); }
  };
  const field = (key: keyof typeof form, name: string) => <div className="field wide"><span>{name}</span><input aria-label={name} type="password" autoComplete={key === "current" ? "current-password" : "new-password"} maxLength={64} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></div>;
  return <Dialog title="Lock" close={close} action={<button type="button" className="primary" disabled={form.new.length < 4} onClick={() => save(form.new)}>{on ? "Change" : "Turn on"}</button>}>
    {error && <p className="notice" role="alert">{error}</p>}
    <div className="fields">{on && field("current", "Current passcode")}{field("new", "New passcode")}{field("again", "New one again")}</div>
    <p className="hint">At least four characters. Each device asks for it when the app opens, and after 15 minutes without use. If you forget it, it can be removed on your server.</p>
    {on && <button type="button" className="link danger" disabled={!form.current} onClick={() => save(null)}>Turn the lock off</button>}
  </Dialog>;
}

function EraseLog({ close }: { close: () => void }) {
  const { toast } = useShell();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const erase = async () => { try { await api("/erase", "POST", { confirm: typed }); announceChange(); close(); toast({ text: "Your log is empty" }); } catch (e) { setError((e as Error).message); } };
  return <Dialog title="Delete everything" close={close} action={<button type="button" className="primary" disabled={typed !== "DELETE"} onClick={erase}>Delete</button>}>
    {error && <p className="notice" role="alert">{error}</p>}
    <p>This deletes every entry, to-do, chapter, person and place. There is no undo.</p>
    <p className="hint">Fitlog itself isn’t touched, and its workouts stay out until you press Sync now. Nightly backups already on your server are kept until they age out.</p>
    <div className="fields"><div className="field wide"><span>Type DELETE</span><input aria-label="Type DELETE" autoComplete="off" autoCapitalize="characters" value={typed} onChange={(e) => setTyped(e.target.value)} /></div></div>
  </Dialog>;
}

export default function Settings() {
  const { toast } = useShell();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<CategoryInfo | "new" | null>(null);
  const [open, setOpen] = useState<"passcode" | "erase" | null>(null);
  const { data: status, error } = useApi<AppStatus>("/status");
  const { data: deleted } = useApi<Entry[]>("/entries/deleted");
  if (!status) return <Problem text={error} />;
  const { fitlog } = status;
  const late = status.last_backup ? daysBetween(status.last_backup, status.today) > 2 : false;
  const sync = async () => {
    setBusy(true);
    try { const { added } = await api<{ added: number }>("/sync", "POST"); announceChange(); toast({ text: added ? `${added} new from Fitlog` : "Fitlog is up to date" }); } catch (e) { toast({ text: (e as Error).message }); }
    setBusy(false);
  };
  const prefer = async (change: Partial<AppStatus["preferences"]>) => { try { await api("/preferences", "PATCH", change); announceChange(); } catch (e) { toast({ text: (e as Error).message }); announceChange(); } };
  const { waking_start, waking_end, overlap } = status.preferences;
  return <>
    <Problem text={error} />
    <header className="head"><div><h1>Settings</h1></div></header>
    <section><h2 className="eyebrow">Categories</h2><div className="panel list settings">
      {status.categories.map((c) => <div key={c.key}><div><strong><i className={`dot c-${c.key}`} />{c.name}</strong><small className="words">{c.words || "Anything that fits nothing else"}</small></div><button className="button" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}>Edit</button></div>)}
      <button className="link" onClick={() => setEditing("new")}>+ Add category</button>
    </div></section>
    <section><h2 className="eyebrow">How totals are counted</h2><div className="panel list settings">
      <div><div><strong>When things overlap</strong><small>{overlap === "split" ? "An hour with two things counts as half an hour of each." : "An hour with two things counts as a full hour of both."}</small></div><div className="row">{([["split", "Split"], ["both", "Count both"]] as const).map(([key, name]) => <button key={key} className="chip" aria-pressed={overlap === key} onClick={() => prefer({ overlap: key })}>{name}</button>)}</div></div>
      <div><div><strong>Waking hours</strong><small>Used to show how much of your day is logged.</small></div><div className="row waking"><input key={`a${waking_start}`} aria-label="Awake from" type="time" defaultValue={toInput(waking_start)} onBlur={(e) => { const at = fromInput(e.target.value); if (at !== null && at !== waking_start) prefer({ waking_start: at }); }} /><small>to</small><input key={`b${waking_end}`} aria-label="Awake until" type="time" defaultValue={toInput(waking_end)} onBlur={(e) => { const at = fromInput(e.target.value); if (at !== null && at !== waking_end % 1440) prefer({ waking_end: at || 1440 }); }} /></div></div>
    </div></section>
    <h2 className="eyebrow under">App and data</h2>
    <section className="panel list settings">
      <Appearance />
      <div><div><strong>Fitlog</strong><small>{!fitlog.connected ? "Not connected on this server." : fitlog.paused ? "Paused since you deleted your log. Sync now brings the workouts back." : fitlog.failed_at ? `Last try failed ${ago(fitlog.failed_at)}: ${fitlog.error}` : fitlog.succeeded_at ? `${fitlog.seen} workouts · checked ${ago(fitlog.succeeded_at)}` : "Waiting for the first sync."}</small></div>{fitlog.connected && <button className="button" disabled={busy} onClick={sync}>{busy ? "Syncing…" : "Sync now"}</button>}</div>
      <div><div><strong>Quick add</strong><small>{status.claude ? "The sentence you type is sent to Claude to be read, with the names and words of your categories. Your people, places, to-dos and past entries are not sent." : "Uses simple rules on your own server. Claude isn’t connected."}</small></div></div>
      <div><div><strong>Backup</strong><small className={late ? "bad" : ""}>{status.last_backup ? `Last copy ${dayMonthYear(status.last_backup)}${late ? ". The nightly backup has stopped." : ", made every night on your server."}` : "The first copy is made tonight."}</small></div></div>
      <div><div><strong>Export everything</strong><small>Every entry in one file. JSON also has your chapters, to-dos and people.</small></div><div className="row"><a className="button" href="/api/export.json" download>JSON</a><a className="button" href="/api/export.csv" download>CSV</a></div></div>
    </section>
    <section><h2 className="eyebrow">Privacy</h2><div className="panel list settings">
      <div><div><strong>Lock the app</strong><small>{status.locked ? "On. Asks for your passcode when the app opens and after 15 minutes without use." : "Off. Anyone holding your unlocked phone can open your log."}</small></div><div className="row">{status.locked && <button className="button" onClick={async () => { await api("/lock", "POST"); window.dispatchEvent(new Event(lockedEvent)); }}>Lock now</button>}<button className="button" onClick={() => setOpen("passcode")}>{status.locked ? "Change" : "Turn on"}</button></div></div>
      <div><div><strong>Delete everything</strong><small>Empties your log for good.</small></div><button className="button danger" onClick={() => setOpen("erase")}>Delete…</button></div>
    </div></section>
    <section><h2 className="eyebrow">Recently deleted</h2><div className="panel list settings">
      {!deleted?.length && <p className="hint">Nothing here. Deleted entries can be brought back for 30 days.</p>}
      {deleted?.map((e) => <div key={e.id}><div><strong>{entryName(e)}</strong><small>{shortDay(e.day)}</small></div><button className="button" onClick={async () => { try { await api(`/entries/${e.id}/restore`, "POST"); announceChange(); } catch (x) { toast({ text: (x as Error).message }); } }}>Restore</button></div>)}
    </div></section>
    {editing && <EditCategory category={editing === "new" ? undefined : editing} close={() => setEditing(null)} />}
    {open === "passcode" && <SetPasscode on={status.locked} close={() => setOpen(null)} />}
    {open === "erase" && <EraseLog close={() => setOpen(null)} />}
  </>;
}
