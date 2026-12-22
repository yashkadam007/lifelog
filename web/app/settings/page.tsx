"use client";
import { useEffect, useState } from "react";
import { useShell } from "@/components/Shell";
import { Problem } from "@/components/Views";
import { announceChange, api, useApi } from "@/lib/api";
import { dayMonthYear, daysBetween, entryName, shortDay } from "@/lib/time";
import { readTheme, setTheme, type Theme } from "@/lib/theme";
import type { AppStatus, Entry } from "@/lib/types";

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

export default function Settings() {
  const { toast } = useShell();
  const [busy, setBusy] = useState(false);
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
  return <>
    <Problem text={error} />
    <header className="head"><div><h1>Settings</h1></div></header>
    <section className="panel list settings">
      <Appearance />
      <div><div><strong>Fitlog</strong><small>{!fitlog.connected ? "Not connected on this server." : fitlog.failed_at ? `Last try failed ${ago(fitlog.failed_at)}: ${fitlog.error}` : fitlog.succeeded_at ? `${fitlog.seen} workouts · checked ${ago(fitlog.succeeded_at)}` : "Waiting for the first sync."}</small></div>{fitlog.connected && <button className="button" disabled={busy} onClick={sync}>{busy ? "Syncing…" : "Sync now"}</button>}</div>
      <div><div><strong>Quick add</strong><small>{status.claude ? "The sentence you type is sent to Claude to be read. Your people, places and past entries are not sent." : "Uses simple rules on your own server. Claude isn’t connected."}</small></div></div>
      <div><div><strong>Backup</strong><small className={late ? "bad" : ""}>{status.last_backup ? `Last copy ${dayMonthYear(status.last_backup)}${late ? ". The nightly backup has stopped." : ", made every night on your server."}` : "The first copy is made tonight."}</small></div></div>
      <div><div><strong>Export everything</strong><small>Every entry in one file. JSON also includes your chapters.</small></div><div className="row"><a className="button" href="/api/export.json" download>JSON</a><a className="button" href="/api/export.csv" download>CSV</a></div></div>
    </section>
    <section><h2 className="eyebrow">Recently deleted</h2><div className="panel list settings">
      {!deleted?.length && <p className="hint">Nothing here. Deleted entries can be brought back for 30 days.</p>}
      {deleted?.map((e) => <div key={e.id}><div><strong>{entryName(e)}</strong><small>{shortDay(e.day)}</small></div><button className="button" onClick={async () => { try { await api(`/entries/${e.id}/restore`, "POST"); announceChange(); } catch (x) { toast({ text: (x as Error).message }); } }}>Restore</button></div>)}
    </div></section>
  </>;
}
