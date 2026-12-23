import Link from "next/link";
import { clockRange, duration, entryName, entryWhen, km } from "@/lib/time";
import type { DayView } from "@/lib/types";

export function DayList({ view }: { view: DayView }) {
  const rows = [...view.carried, ...view.entries].map((e) => {
    const carried = e.day !== view.day;
    const when = carried ? `From yesterday · ${clockRange(0, e.end_min! - 1440)}` : entryWhen(e);
    const info = [
      e.status !== "happened" && e.status,
      e.distance_km && km(e.distance_km),
      e.people.join(", "),
      e.start_min !== null && e.minutes && duration(e.minutes),
    ].filter(Boolean);
    return {
      id: e.id,
      time: carried ? 0 : e.start_min,
      when,
      info: info.join(" · "),
      title: (e.starred ? "★ " : "") + entryName(e),
      category: e.category,
      href: `/entry/?id=${e.id}`,
    };
  });
  for (const t of view.tasks) {
    if (t.day !== view.day || t.planned_min === null) continue;
    rows.push({
      id: t.id,
      time: t.planned_min,
      when: clockRange(t.planned_min, t.planned_min + t.estimate_min!),
      title: t.title,
      info: "To do",
      category: t.category ?? "other",
      href: "/todo/",
    });
  }
  rows.sort((a, b) => (a.time ?? 1440) - (b.time ?? 1440));
  return (
    <section className="panel list day-list" aria-label="Chronological day">
      {!rows.length && <p>Nothing logged yet.</p>}
      {rows.map((r) => (
        <Link key={r.id} href={r.href}>
          <small>{r.when}</small>
          <div>
            <strong>
              <i className={`dot c-${r.category}`} />
              {r.title}
            </strong>
            {r.info && <small>{r.info}</small>}
          </div>
        </Link>
      ))}
    </section>
  );
}
