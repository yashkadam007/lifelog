"use client";
import { useEffect, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { useShell } from "@/components/Shell";
import { CATEGORY_ICONS, Icon } from "@/components/Icon";
import { Choice, Head, Kind, Problem, useAct } from "@/components/Views";
import { announceChange, api, lockedEvent, useApi } from "@/lib/api";
import { dayMonthYear, daysBetween, entryName, fromInput, shortDay, toInput } from "@/lib/time";
import { readTheme, setTheme, type Theme } from "@/lib/theme";
import type { AppStatus, CategoryInfo, Entry } from "@/lib/types";

const ago = (stamp: string) => {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(`${stamp}Z`).getTime()) / 6e4));
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : minutes < 2880 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} days ago`;
};

const Item = ({ name, about, bad, children }: { name: React.ReactNode; about: React.ReactNode; bad?: boolean; children?: React.ReactNode }) => <div className="li"><div><strong>{name}</strong><small className={bad ? "bad" : ""}>{about}</small></div>{children}</div>;

function Appearance() {
  const [theme, choose] = useState<Theme | null>(null);
  useEffect(() => choose(readTheme()), []);
  return <Item name="Appearance" about={theme === "system" ? "Follows this device." : "Set on this device only."}><Choice label="Appearance" value={theme} options={[["system", "Auto"], ["light", "Light"], ["dark", "Dark"]]} change={(t) => { setTheme(t); choose(t); }} /></Item>;
}

const COLOURS = ["blue", "orange", "teal", "violet", "pink", "green", "red", "yellow", "grey"];

/** Changes to a category you already have are saved as you make them. */
function EditCategory({ category, close }: { category?: CategoryInfo; close: () => void }) {
  const act = useAct();
  const [form, setForm] = useState({ name: category?.name ?? "", colour: category?.colour ?? "green", icon: category?.icon ?? "other", words: category?.words ?? "" });
  const put = (next: Partial<typeof form>, save = true) => { const all = { ...form, ...next }; setForm(all); if (category && save && all.name.trim()) void act(() => api(`/categories/${category.key}`, "PUT", all)); };
  const typed = () => { if (category && (form.name !== category.name || form.words !== category.words)) put({}); };
  const fixed = category && ["exercise", "other"].includes(category.key);
  return <div className="ce">
    <div className="wrap" role="group" aria-label="Colour">{COLOURS.map((c) => <button type="button" key={c} className={`sw tone-${c}`} aria-label={c} aria-pressed={form.colour === c} onClick={() => put({ colour: c })} />)}</div>
    <div className={`wrap tone-${form.colour}`} role="group" aria-label="Icon">{CATEGORY_ICONS.map((i) => <button type="button" key={i} className="icp" aria-label={`${i} icon`} aria-pressed={form.icon === i} onClick={() => put({ icon: i })}><Icon name={i} /></button>)}</div>
    <label><small>Name</small><input className="box" aria-label="Name" value={form.name} maxLength={40} placeholder="Photography" onChange={(e) => put({ name: e.target.value }, false)} onBlur={typed} /></label>
    <label><small>Words that mean this category when you log</small><textarea className="box" aria-label="Words" rows={2} maxLength={1000} value={form.words} placeholder="camera photos shoot" onChange={(e) => put({ words: e.target.value }, false)} onBlur={typed} /></label>
    {category ? !fixed && <button type="button" className="lk bad" onClick={async () => { if (window.confirm(`Delete ${category.name}? Its entries move to the last category, and that can’t be undone.`) && await act(() => api(`/categories/${category.key}`, "DELETE"))) close(); }}>Delete this category</button>
      : <div className="wrap"><button type="button" className="btn solid" disabled={!form.name.trim()} onClick={async () => { if (await act(() => api("/categories", "POST", form))) close(); }}>Add category</button><button type="button" className="btn" onClick={close}>Cancel</button></div>}
  </div>;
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
  return <Dialog title="Lock" close={close} action={<button type="button" className="btn solid" disabled={form.new.length < 4} onClick={() => save(form.new)}>{on ? "Change" : "Turn on"}</button>}>
    {error && <p className="notice" role="alert">{error}</p>}
    <div className="fields">{on && field("current", "Current passcode")}{field("new", "New passcode")}{field("again", "New one again")}</div>
    <p className="hint">At least four characters. Each device asks for it when the app opens, and after 15 minutes without use. If you forget it, it can be removed on your server.</p>
    {on && <button type="button" className="lk bad" disabled={!form.current} onClick={() => save(null)}>Turn the lock off</button>}
  </Dialog>;
}

function EraseLog({ close }: { close: () => void }) {
  const { toast } = useShell();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const erase = async () => { try { await api("/erase", "POST", { confirm: typed }); announceChange(); close(); toast({ text: "Your log is empty" }); } catch (e) { setError((e as Error).message); } };
  return <Dialog title="Delete everything" close={close} action={<button type="button" className="btn solid" disabled={typed !== "DELETE"} onClick={erase}>Delete</button>}>
    {error && <p className="notice" role="alert">{error}</p>}
    <p>This deletes every entry, to-do, chapter, person and place. There is no undo.</p>
    <p className="hint">Fitlog itself isn’t touched, and its workouts stay out until you press Sync now. Nightly backups already on your server are kept until they age out.</p>
    <div className="fields"><div className="field wide"><span>Type DELETE</span><input aria-label="Type DELETE" autoComplete="off" autoCapitalize="characters" value={typed} onChange={(e) => setTyped(e.target.value)} /></div></div>
  </Dialog>;
}

export default function Settings() {
  const { toast } = useShell();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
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
    <Head title="Settings" />
    <section className="sset"><h2>Categories</h2><div>
      {status.categories.map((c) => <div key={c.key}><div className="li"><Kind of={c.key} /><div><strong>{c.name}</strong><small className="words">{c.words || "Anything that fits nothing else"}</small></div><button className="btn" aria-label={`Edit ${c.name}`} aria-expanded={editing === c.key} onClick={() => setEditing(editing === c.key ? null : c.key)}>{editing === c.key ? "Done" : "Edit"}</button></div>
        {editing === c.key && <EditCategory category={c} close={() => setEditing(null)} />}</div>)}
      {editing === "new" ? <EditCategory close={() => setEditing(null)} /> : <button className="lk" onClick={() => setEditing("new")}>Add a category</button>}</div></section>
    <section className="sset"><h2>Counting time</h2><div>
      <Item name="Two things at once" about={overlap === "split" ? "An hour with both counts as half an hour each." : "An hour with both counts as a full hour each."}><Choice label="Two things at once" value={overlap} options={[["split", "Split"], ["both", "Count both"]]} change={(key) => prefer({ overlap: key })} /></Item>
      <Item name="Waking hours" about="Sets the length of the day bar and your free time."><div className="wrap"><input key={`a${waking_start}`} className="time" aria-label="Awake from" type="time" defaultValue={toInput(waking_start)} onBlur={(e) => { const at = fromInput(e.target.value); if (at !== null && at !== waking_start) prefer({ waking_start: at }); }} /><small>to</small><input key={`b${waking_end}`} className="time" aria-label="Awake until" type="time" defaultValue={toInput(waking_end)} onBlur={(e) => { const at = fromInput(e.target.value); if (at !== null && at !== waking_end % 1440) prefer({ waking_end: at || 1440 }); }} /></div></Item></div></section>
    <section className="sset"><h2>Privacy and display</h2><div><Appearance />
      <Item name="Lock" about={status.locked ? "On. Asks for your passcode when the app opens and after 15 minutes without use." : "Off. Anyone holding your unlocked phone can open your log."}><div className="wrap">{status.locked && <button className="btn" onClick={async () => { await api("/lock", "POST"); window.dispatchEvent(new Event(lockedEvent)); }}>Lock now</button>}<button className="btn" onClick={() => setOpen("passcode")}>{status.locked ? "Change" : "Turn on"}</button></div></Item></div></section>
    <section className="sset"><h2>Your data</h2><div>
      <Item name="Fitlog" about={!fitlog.connected ? "Not connected on this server." : fitlog.paused ? "Paused since you deleted your log. Sync now brings the workouts back." : fitlog.failed_at ? `Last try failed ${ago(fitlog.failed_at)}: ${fitlog.error}` : fitlog.succeeded_at ? `${fitlog.seen} workouts, checked ${ago(fitlog.succeeded_at)}.` : "Waiting for the first sync."}>{fitlog.connected && <button className="btn" disabled={busy} onClick={sync}>{busy ? "Syncing…" : "Sync now"}</button>}</Item>
      <Item name="Backup" bad={late} about={status.last_backup ? `Last copy ${dayMonthYear(status.last_backup)}${late ? ". The nightly backup has stopped." : ", made every night on your server."}` : "The first copy is made tonight."} />
      <Item name="Quick add" about={status.claude ? "The sentence you type is sent to Claude to be read, with the names and words of your categories. Your people, places, to-dos and past entries are not sent." : "Uses simple rules on your own server. Claude isn’t connected."} />
      <Item name="Export" about="Every entry in one file. JSON also has your chapters, to-dos and people."><div className="wrap"><a className="btn" href="/api/export.json" download>JSON</a><a className="btn" href="/api/export.csv" download>CSV</a></div></Item></div></section>
    <section className="sset"><h2>Deleted</h2><div>
      {!deleted?.length && <p className="dim">Nothing here. Deleted entries can be brought back for 30 days.</p>}
      {deleted?.map((e) => <Item key={e.id} name={entryName(e)} about={shortDay(e.day)}><button className="btn" aria-label={`Restore ${entryName(e)}`} onClick={async () => { try { await api(`/entries/${e.id}/restore`, "POST"); announceChange(); } catch (x) { toast({ text: (x as Error).message }); } }}>Restore</button></Item>)}
      <Item name="Delete everything" about="Empties your log for good."><button className="btn bad" onClick={() => setOpen("erase")}>Delete…</button></Item></div></section>
    {open === "passcode" && <SetPasscode on={status.locked} close={() => setOpen(null)} />}
    {open === "erase" && <EraseLog close={() => setOpen(null)} />}
  </>;
}
