const PATHS = {
  today: "M4 6h16M4 12h10M4 18h13",
  calendar: "M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3zM3 10h18M8 3v4M16 3v4",
  todo: "M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4zM8.500 12.200l2.500 2.500 4.800-5.200",
  search: "M17.500 11a6.500 6.500 0 1 1-13 0 6.500 6.500 0 0 1 13 0zM16 16l5 5",
  chapters: "M6 4h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM3 10h18",
  year: "M5 20v-7M12 20V5M19 20v-11",
  people: "M12.500 8a3.500 3.500 0 1 1-7 0 3.500 3.500 0 0 1 7 0zM3 20c0-3.500 2.700-6 6-6s6 2.500 6 6M16 5.200a3.500 3.500 0 0 1 0 5.800M18 14.600c1.900.8 3 2.900 3 5.400",
  atlas: "M12 21s7-6.200 7-11.500a7 7 0 1 0-14 0C5 14.800 12 21 12 21zM14.500 9.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z",
  settings: "M4 7h10M18 7h2M4 17h2M10 17h10M18 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM10 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  plus: "M12 5v14M5 12h14",
  back: "M15 18l-6-6 6-6",
  forward: "M9 18l6-6-6-6",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  check: "M5 12.500l4.500 4.500L19 7.500",
  exercise: "M7 5.500v13M3 9v6M17 5.500v13M21 9v6M7 12h10",
  food: "M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21V3c-2 1-3 3.500-3 6.500 0 2 1 3 3 3",
  outings: "M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM14.500 6v12",
  travel: "M21 3L3 10.500l7 3 3 7.500zM21 3L10 13.500",
  learning: "M12 6c-2-1.500-5-2-9-2v14c4 0 7 .5 9 2 2-1.500 5-2 9-2V4c-4 0-7 .5-9 2zM12 6v14",
  other: "M12 7v5l3 2M20.500 12a8.500 8.500 0 1 1-17 0 8.500 8.500 0 0 1 17 0z",
  star: "M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900-5.200-2.800-5.200 2.800 1-5.900L3.500 9.700l5.900-.8z",
  close: "M6 6l12 12M18 6L6 18",
  camera: "M4 8h3l2-3h6l2 3h3v11H4zM15 13a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  music: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  home: "M3 11l9-7 9 7M6 9.500V20h12V9.500",
  work: "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
  heart: "M12 20s-8-5-8-11a4.500 4.500 0 0 1 8-2.500A4.500 4.500 0 0 1 20 9c0 6-8 11-8 11z",
};
export type IconName = keyof typeof PATHS;
/** What a category can choose from. Keep in step with ICONS in vocabulary.py. */
export const CATEGORY_ICONS = ["exercise", "food", "travel", "outings", "learning", "other", "camera", "music", "home", "work", "heart"] as const satisfies IconName[];

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === "more" ? 3.5 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
