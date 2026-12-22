export type Category = "exercise" | "food" | "travel" | "outings" | "learning" | "other";
export type Status = "planned" | "happened" | "skipped";
export type PartOfDay = "morning" | "afternoon" | "evening";
export type ChapterType = "trip" | "home" | "project" | "habit";

export interface Place { id: string; name: string; path: string[] }

export interface Entry {
  id: string; title: string; category: Category; activity: string | null; status: Status;
  day: string; start_min: number | null; end_min: number | null; minutes: number | null;
  part_of_day: PartOfDay | null; distance_km: number | null; place: Place | null;
  people: string[]; foods: string[]; note: string; fields: Record<string, string>; source: string;
}

/** The part of an entry a person edits, in quick add and on the entry page alike. */
export interface EntryValues {
  title: string; category: Category; activity: string | null; status: Status; day: string;
  start_min: number | null; end_min: number | null; duration_min: number | null; part_of_day: PartOfDay | null;
  distance_km: number | null; place: string | null; people: string[]; foods: string[]; note: string;
}

export interface Chapter {
  id: string; title: string; type: ChapterType; start_day: string; end_day: string | null; parent_id: string | null;
  rule_category: Category | null; rule_word: string | null; goal: string; note: string; people: string[];
}

export interface Summary {
  entries: number; logged_minutes: number; run_km: number;
  people: [string, number][]; category_minutes: Partial<Record<Category, number>>;
}

export interface DayView {
  day: string; today: string; now_min: number; entries: Entry[]; carried: Entry[]; chapters: Chapter[];
  summary: Summary; waking_minutes: number; logged_waking_minutes: number;
  gaps: { start: number; end: number }[]; on_this_day: Entry[];
}

export interface RangeView { start: string; end: string; today: string; entries: Entry[]; chapters: Chapter[]; summary: Summary }

export interface EntryDetail {
  entry: Entry; chapters: Chapter[]; before: Entry | null; after: Entry | null; overlaps: Entry[];
  visit_count: number; first_visit: string | null;
}

export interface ChapterCard { chapter: Chapter; summary: Summary; children: Chapter[] }
export interface ChapterDetail extends ChapterCard {
  today: string; parent: Chapter | null; entries: Entry[]; overlapping: Chapter[]; weekly_km: [string, number][];
}

export interface DraftEntry extends Omit<EntryValues, "note"> { guessed: string[] }
export interface DraftChapter {
  title: string; type: ChapterType; start_day: string; end_day: string; people: string[];
  stops: { title: string; start_day: string; end_day: string }[]; guessed: string[];
}
export interface Suggestion {
  draft: { entries: DraftEntry[]; chapter: DraftChapter | null };
  inside: string[][]; visits: number[]; already_logged: number;
}

export interface AppStatus {
  today: string; timezone: string; claude: boolean; fitlog_url: string; last_backup: string | null;
  fitlog: { connected: boolean; succeeded_at: string | null; failed_at: string | null; error: string | null; seen: number };
  people: string[]; places: string[];
}

export const CATEGORIES: Record<Category, string> = {
  exercise: "Exercise", food: "Food & drink", travel: "Travel & transit",
  outings: "Outings & culture", learning: "Learning", other: "Everything else",
};
export const CHAPTER_TYPES: Record<ChapterType, string> = { trip: "Trip", home: "Home visit", project: "Project", habit: "Habit" };
