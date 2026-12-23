/** A key from the person's own list; Shell knows its name and colour. */
export type Category = string;
export type Status = "planned" | "ongoing" | "happened" | "skipped";
export type PartOfDay = "morning" | "afternoon" | "evening";
export type ChapterType = "trip" | "home" | "project" | "habit";

export interface Place { id: string; name: string; path: string[] }

export interface Entry {
  workout_fields: Record<string,string> | null;
  reuse: string[]|null;
  updated_at:string;
  starred: boolean;
  id: string; parent_id: string | null; title: string; category: Category; activity: string | null; status: Status;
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
  rule_category: Category | null; rule_word: string | null; goal: string; note: string; people: string[]; place: Place | null;
}

export interface Summary {
  entries: number; logged_minutes: number; logged_days:number; trips:number; trip_days:number;
  people: [string, number][]; category_minutes: Record<Category, number>;
}

export interface DayView {
  awaiting:Entry[]; overdue:Task[];
  note: string; skipped: [number, number][];
  day: string; today: string; now_min: number; entries: Entry[]; carried: Entry[]; chapters: Chapter[]; ongoing: Entry[]; tasks: Task[];
  summary: Summary; waking_minutes: number; logged_waking_minutes: number;
  gaps: { start: number; end: number }[]; on_this_day: Entry[];
}

/** Minutes per category on each logged day. */
export type Days = Record<string, Record<Category, number>>;

export interface RangeView { start: string; end: string; today: string; entries: Entry[]; chapters: Chapter[]; tasks: Task[]; summary: Summary; days: Days }

export interface EntryDetail {
  entry: Entry; parent: Entry | null; inside: Entry[]; chapters: Chapter[]; before: Entry | null; after: Entry | null; overlaps: Entry[];
  visit_count: number; first_visit: string | null;
}

export interface ChapterCard { chapter: Chapter; summary: Summary; children: Chapter[] }
export interface ChapterDetail extends ChapterCard {
  today: string; parent: Chapter | null; entries: Entry[]; overlapping: Chapter[];
}

export interface DraftEntry extends Omit<EntryValues, "note"> { guessed: string[] }
export interface DraftChapter {
  title: string; type: ChapterType; start_day: string; end_day: string; place: string | null; people: string[];
  stops: { title: string; start_day: string; end_day: string }[]; guessed: string[];
}
export interface Correction {entry: Entry; changes: Record<string,unknown>; before: Record<string,unknown>}
export interface Suggestion {
  draft: { entries: DraftEntry[]; chapter: DraftChapter | null; tasks: Todo[]; finished: boolean; finish_min: number | null };
  choices: Entry[]; matches: Task[][]; edits: Correction[] | null;
  inside: string[][]; visits: number[]; finishing: Entry | null; already_logged: number;
}

export interface AppStatus {
  today: string; now_min: number; timezone: string; claude: boolean; fitlog_url: string; last_backup: string | null;
  fitlog: { connected: boolean; paused: boolean; succeeded_at: string | null; failed_at: string | null; error: string | null; seen: number };
  people: string[]; places: string[]; categories: CategoryInfo[]; preferences: { waking_start: number; waking_end: number; overlap: Overlap }; locked: boolean;
}

export const CHAPTER_TYPES: Record<ChapterType, string> = { trip: "Trip", home: "Home visit", project: "Project", habit: "Habit" };

export interface CategoryInfo { key: string; name: string; colour: string; icon: string; words: string }
export type Overlap = "split" | "both";
export interface Repeat { every: number; unit: "day"|"week"|"month"|"year"; basis: "scheduled"|"completed"; anchor?: number|null }
export interface Schedule { deadline?: string|null; reminder_day?: string|null; reminder_min?: number|null; repeat?: Repeat|null }
export interface Todo extends Schedule {title: string; day:string|null}
export interface Task extends Todo {
  id:string; note:string; done_day:string|null; entry_id:string|null;
  category:string|null; estimate_min:number|null; planned_min:number|null; someday:boolean;
  needs:string[]; waiting_for:string[]; subtasks:{title:string;done:boolean}[];
}
export interface Options {
  day:string; windows:{start:number;end:number}[]; candidates:Task[]; reserved:Task[]; untimed:string[];
}
export interface TaskList { today: string; open: Task[]; done: Task[]; due: Task[] }

export interface SearchResults {
  incomplete:boolean;distance:number|null;
  intent:string|null;count:number;days:number;
  query: {
    strict: string[];
    words: string[]; category: string | null; activity: string | null; people: string[]; place: string | null; start: string | null; end: string | null;
    completions:boolean;
    least_km: number | null; most_km: number | null; least_minutes: number | null; most_minutes: number | null; wants_latest: boolean;
  };
  entries: Entry[]; summary: Summary; chapters: Chapter[]; first_day: string | null; last_day: string | null;
}

export interface YearView {
  year: number | null; years: number[]; start: string; end: string; summary: Summary; overlap: Overlap; chapters: Chapter[];
  days: Days;
  days_away: number; new_places: number; waking_share: number; people: { name: string; times: number; minutes: number; trip_days: number }[];
}

/** Days in each of the last twelve months, oldest first: ["2026-03", 4]. */
export type Months = [string, number][];
export interface Person { id: string; name: string; relation: string; note: string }
export interface PersonCard { person: Person; times: number; minutes: number; last: Entry | null; often: string[]; trips: number; trip_days: number; last_day: string | null; chapters: Chapter[]; months: Months }
export interface PersonDetail extends PersonCard {
  today: string; first_day: string | null; together: [string, number][]; also: [string, number][]; places: [string, number][]; entries: Entry[];
}

export interface AtlasPlace extends Place { parent_id: string | null }
export interface PlaceCard { place: AtlasPlace; visits: number; trips: number; days: number; minutes: number; first_day: string | null; last_day: string | null; category: Category | null; months: Months }
export interface Atlas { today: string; places: PlaceCard[]; foods: { name: string; times: number; last: Entry; usual: string | null }[] }
export interface PlaceDetail extends PlaceCard { today: string; around: AtlasPlace[]; children: PlaceCard[]; entries: Entry[]; foods: [string, number][]; people: [string, number][]; chapters: Chapter[] }
