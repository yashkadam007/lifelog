import Link from "next/link";
import { addMonths, mondayOf, addDays } from "@/lib/time";
import { Icon } from "./Icon";

export function ViewTabs({ here, day }: { here: "day" | "week" | "month"; day: string }) {
  const tabs = [["day", `/?day=${day}`, "Day"], ["week", `/week/?day=${day}`, "Week"], ["month", `/month/?day=${day}`, "Month"]] as const;
  return <div className="tabs">{tabs.map(([key, href, name]) => <Link key={key} href={href} aria-current={here === key ? "page" : undefined}>{name}</Link>)}</div>;
}

export function Stepper({ unit, day }: { unit: "day" | "week" | "month"; day: string }) {
  const step = (n: number) => unit === "day" ? `/?day=${addDays(day, n)}` : unit === "week" ? `/week/?day=${addDays(mondayOf(day), 7 * n)}` : `/month/?day=${addMonths(day, n)}`;
  return <div className="stepper">
    <Link href={step(-1)} aria-label={`Previous ${unit}`}><Icon name="back" /></Link>
    <Link href={step(1)} aria-label={`Next ${unit}`}><Icon name="forward" /></Link>
  </div>;
}

export function Problem({ text }: { text?: string }) {
  return text ? <p className="notice" role="alert">{text}</p> : null;
}

export function Stat({ value, label }: { value: React.ReactNode; label: string }) {
  return <div className="stat"><b>{value}</b><span>{label}</span></div>;
}
