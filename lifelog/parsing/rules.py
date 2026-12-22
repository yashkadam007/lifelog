"""Quick add without a model: instant, private and offline.

Each step takes what it recognises out of the text and leaves CUT behind, so a later step cannot read
the same words twice and a phrase stops where a time or date used to be.
"""

import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from lifelog.parsing.draft import Draft, DraftChapter, DraftEntry, DraftStop
from lifelog.vocabulary import Category, PartOfDay, Status

CUT = " ¦ "
MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
WEEKDAYS = "monday tuesday wednesday thursday friday saturday sunday".split()
MONTH = r"(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?"
DAY_NUMBER = r"(\d{1,2})(?:st|nd|rd|th)?"
CLOCK = r"(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?"
NOT_A_CLOCK = r"(?![\d:.]*\d|\s*(?:km|k\b|mi\b|miles|m\b|min|h\b|hr|hour|pages?|people|reps|sets|times|%|kg))"
ARROW = r"(?:->|→)"
MEALS = {"breakfast", "lunch", "dinner", "brunch", "coffee", "tea", "snack", "snacks", "drinks", "supper"}
NOT_NAMES = {"the", "a", "an", "my", "me", "some", "everyone", "friends", "family"}

KEYWORDS = {
    Category.EXERCISE: "run ran running jog jogged gym workout hike hiked hiking swim swam yoga cycling cycled ride "
    "football badminton tennis cricket climbing walk walked marathon tempo",
    Category.FOOD: " ".join(MEALS) + " ate restaurant cafe",
    Category.TRAVEL: "flight flew drive drove train bus cab taxi travelled traveled commute airport",
    Category.OUTINGS: "movie movies film temple museum shopping concert show party puja safari beach park play gallery",
    Category.LEARNING: "read reading book course class lecture study studied japanese lesson audiobook practice",
}
ACTIVITIES = {
    "run": "run ran running jog jogged marathon",
    "gym": "gym workout",
    "hike": "hike hiked hiking",
    "swim": "swim swam",
    "cycle": "cycling cycled",
    "walk": "walk walked",
}
MORNING_WORDS = {"morning", "breakfast", "sunrise", "dawn"}
LATE_WORDS = {
    "evening",
    "night",
    "tonight",
    "dinner",
    "afternoon",
    "lunch",
    "movie",
    "drinks",
    "sunset",
    "supper",
}


@dataclass
class _Text:
    """The words not yet understood, plus the full sentence for context."""

    rest: str
    words: set[str]
    guessed: set[str] = field(default_factory=set)

    def take(self, pattern: str) -> re.Match | None:
        match = re.search(pattern, self.rest, re.IGNORECASE)
        if match:
            self.rest = self.rest[: match.start()] + CUT + self.rest[match.end() :]
        return match


class RulesParser:
    def parse(self, text: str, *, now: datetime, day: date) -> Draft:
        text = " ".join(text.replace("–", "-").replace("—", "-").split())
        if chapter := _chapter(text, now.date()):
            return Draft(chapter=chapter)
        parts = re.split(
            r"\s*(?:,\s*)?\b(?:and then|then|followed by|after that)\b\s*|\s*;\s*", text, flags=re.I
        )
        entries: list[DraftEntry] = []
        for part in parts:
            if not re.search(r"\w", part):
                continue
            entry, said_day = _entry(part, now, day)
            if entries and not said_day:
                # "ran on Tuesday, then coffee" means coffee on Tuesday too.
                entry, _ = _entry(part, now, entries[-1].day)
                entry.guessed = sorted({*entry.guessed, "day"})
            entries.append(entry)
        return Draft(entries=entries)


def _nearest(day_number: int, month: int, year: int | None, today: date) -> date | None:
    """A date with no year means whichever year puts it closest to today."""
    options = []
    for candidate in [year] if year else [today.year - 1, today.year, today.year + 1]:
        try:
            options.append(date(candidate, month, day_number))
        except ValueError:
            continue
    return min(options, key=lambda d: abs((d - today).days), default=None)


def _month(name: str) -> int:
    return MONTHS.index(name[:3].lower()) + 1


def _chapter(text: str, today: date) -> DraftChapter | None:
    forms = [
        (
            rf"\b{DAY_NUMBER}\s*(?:{MONTH})?\s*(?:-|to|until|till)\s*{DAY_NUMBER}\s+{MONTH}(?:\s+(\d{{4}}))?",
            (1, 2, 3, 4),
        ),
        (
            rf"\b{MONTH}\s+{DAY_NUMBER}\s*(?:-|to|until|till)\s*(?:{MONTH}\s+)?{DAY_NUMBER}\b(?:,?\s+(\d{{4}}))?",
            (2, 1, 4, 3),
        ),
    ]
    for pattern, (d1, m1, d2, m2) in forms:
        match = re.search(pattern, text, re.IGNORECASE)
        if not match:
            continue
        year = int(match[5]) if match[5] else None
        first, last = match[m1] or match[m2], match[m2] or match[m1]
        end = _nearest(int(match[d2]), _month(last), year, today)
        if end is None:
            return None
        start = None
        for candidate_year in (end.year, end.year - 1):
            try:
                start = date(candidate_year, _month(first), int(match[d1]))
            except ValueError:
                return None
            if start <= end:
                break
        if start is None or start >= end:
            return None
        before, after = text[: match.start()], text[match.end() :]
        rest = _Text(f"{before}{CUT}{after}", set())
        # "with Robin, Tokyo then Kyoto": a list joined by "then" is stops, not more people.
        route = rest.take(rf"(?:^|[,¦])\s*([^,¦]+(?:\s*(?:\bthen\b|{ARROW})\s*[^,¦]+)+)\s*$")
        people = _people(rest)
        title, *others = [p for p in (_tidy(p) for p in re.split(r"[¦,]", rest.rest)) if p] or ["New chapter"]
        title = re.sub(r"^(?:trip to|visit to|went to|visited|going to)\s+", "", title, flags=re.I)
        if route:
            others.append(route[1])
        names = [_tidy(n) for o in others for n in re.split(rf"\bthen\b|\band\b|{ARROW}", o, flags=re.I)]
        names = [n for n in names if n]
        return DraftChapter(
            title=_capital(title),
            start_day=start,
            end_day=end,
            people=people,
            stops=_split_evenly([_capital(n) for n in names], start, end),
            guessed=["type", *(["stops"] if names else []), *([] if year else ["year"])],
        )
    return None


def _split_evenly(names: list[str], start: date, end: date) -> list[DraftStop]:
    nights = (end - start).days
    if not names or len(names) > max(nights, 1):
        return []
    edges = [start + timedelta(days=round(i * nights / len(names))) for i in range(len(names) + 1)]
    return [DraftStop(title=n, start_day=edges[i], end_day=edges[i + 1]) for i, n in enumerate(names)]


def _entry(part: str, now: datetime, default_day: date) -> tuple[DraftEntry, bool]:
    text = _Text(part, set(re.findall(r"[a-z]+", part.lower())))
    day, said_day = _day(text, now.date(), default_day)
    category = _category(text)
    activity = next((a for a, words in ACTIVITIES.items() if text.words & set(words.split())), None)
    distance = _distance(text)
    duration = _duration(text)
    start, end = _times(text, day, now)
    part_of_day = _part_of_day(text) if start is None else None
    # "ran this morning" loses the words, "night shift" and "morning run" keep them.
    text.take(
        r"\b(?:(?:this|in the)\s+(?:morning|afternoon|evening|night)\b"
        r"|(?:morning|afternoon|evening|night)\b(?=\s*(?:$|[¦,.]|(?:with|at|in|for|had|ate)\b)))"
    )
    foods = _foods(text, category)
    people = _people(text)
    place = _place(text)
    title = _title(text, activity, category)

    if start is not None and end is None and duration:
        end, duration = start + duration, None
    elif start is not None and end is not None:
        duration = None
    planned = day > now.date() or (
        day == now.date() and start is not None and start > now.hour * 60 + now.minute
    )
    entry = DraftEntry(
        title=title[:160], category=category, activity=activity, day=day, start_min=start, end_min=end,
        duration_min=duration, part_of_day=part_of_day, distance_km=distance, place=place, people=people,
        foods=foods, status=Status.PLANNED if planned else Status.HAPPENED, guessed=sorted(text.guessed),
    )  # fmt: skip
    return entry, said_day


def _day(text: _Text, today: date, default: date) -> tuple[date, bool]:
    if match := text.take(r"\b(\d{4})-(\d{2})-(\d{2})\b"):
        try:
            return date(int(match[1]), int(match[2]), int(match[3])), True
        except ValueError:
            pass
    for pattern, d, m in (
        (rf"\b(?:on\s+)?{DAY_NUMBER}\s+(?:of\s+)?{MONTH}(?![a-z])(?:,?\s+(\d{{4}}))?", 1, 2),
        (rf"\b(?:on\s+)?{MONTH}\s+{DAY_NUMBER}\b(?!:)(?:,?\s+(\d{{4}}))?", 2, 1),
    ):
        if match := text.take(pattern):
            found = _nearest(int(match[d]), _month(match[m]), int(match[3]) if match[3] else None, today)
            if found:
                if not match[3]:
                    text.guessed.add("day")
                return found, True
    if text.take(r"\bday before yesterday\b"):
        return today - timedelta(days=2), True
    if re.search(r"\blast night\b", text.rest, re.I):
        text.rest = re.sub(r"\blast night\b", " night ", text.rest, flags=re.I)
        return today - timedelta(days=1), True
    if re.search(r"\byesterday\b", text.rest, re.I):
        text.rest = re.sub(r"\byesterday\b", CUT, text.rest, flags=re.I)
        return today - timedelta(days=1), True
    if text.take(r"\btomorrow\b"):
        return today + timedelta(days=1), True
    if match := text.take(r"\b(\d{1,2}) days ago\b"):
        return today - timedelta(days=int(match[1])), True
    if match := text.take(
        rf"\b(?:on\s+)?(?:(last|next|this)\s+)?({'|'.join(WEEKDAYS)}|mon|tues?|wed|thurs?|fri)\b"
    ):
        target = next(i for i, name in enumerate(WEEKDAYS) if name.startswith(match[2].lower()))
        if (match[1] or "").lower() == "next":
            return today + timedelta(days=(target - today.weekday() - 1) % 7 + 1), True
        return today - timedelta(days=(today.weekday() - target - 1) % 7 + 1), True
    if (
        text.take(r"\btoday\b")
        or "tonight" in text.words
        or re.search(r"\bthis (?:morning|afternoon|evening)", text.rest, re.I)
    ):
        text.rest = re.sub(r"\btonight\b", " night ", text.rest, flags=re.I)
        return today, True
    return default, False


def _category(text: _Text) -> Category:
    text.guessed.add("category")
    lookup = {word: category for category, words in KEYWORDS.items() for word in words.split()}
    for word in re.findall(r"[a-z]+", text.rest.lower()):
        if word in lookup:
            return lookup[word]
    return Category.OTHER


def _distance(text: _Text) -> float | None:
    match = text.take(
        r"(?<![₹$€£\d.])(\d+(?:\.\d+)?)\s*(kms?|kilomet(?:er|re)s?|k|miles?|mi)\b(?!\s*(?:/|per|steps|calories))"
    )
    if not match:
        return None
    kilometres = float(match[1]) * (1.609344 if match[2].lower().startswith("mi") else 1)
    return round(kilometres, 2) if 0 < kilometres <= 2000 else None


def _duration(text: _Text) -> int | None:
    lead = r"(?:\bfor\s+)?(?:\b(?:about|around)\s+)?"
    hours, minutes = r"(?:hours?|hrs?|h)\b", r"(?:minutes?|mins?|m)\b"
    if match := text.take(
        rf"{lead}\b(\d+(?:\.\d+)?)\s*{hours}(?:\s*(?:and\s+)?(\d{{1,2}})\s*(?:{minutes})?)?"
    ):
        total = float(match[1]) * 60 + int(match[2] or 0)
    elif match := text.take(rf"{lead}\b(\d{{1,3}})\s*{minutes}"):
        total = int(match[1])
    elif text.take(rf"{lead}\bhalf an hour\b"):
        total = 30
    elif text.take(rf"{lead}\ban hour and a half\b"):
        total = 90
    elif text.take(rf"{lead}\ban hour\b"):
        total = 60
    else:
        return None
    return round(total) if 0 < total <= 1440 else None


def _times(text: _Text, day: date, now: datetime) -> tuple[int | None, int | None]:
    def valid(hour: str, minute: str | None) -> bool:
        return int(hour) <= 24 and int(minute or 0) < 60

    joined = rf"(?:\bfrom\s+)?\b{CLOCK}\s*(?:-|to|till|until)\s*{CLOCK}(?!\w){NOT_A_CLOCK}"
    between = rf"\bbetween\s+{CLOCK}\s+and\s+{CLOCK}(?!\w){NOT_A_CLOCK}"
    for pattern in (between, joined):
        match = re.search(pattern, text.rest, re.IGNORECASE)
        if match and valid(match[1], match[2]) and valid(match[4], match[5]):
            text.take(pattern)
            return _range(text, match, day, now)
    single = (
        rf"\b(?:at|around|from|by|@)\s*{CLOCK}(?!\w){NOT_A_CLOCK}",
        r"\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?!\w)",
        r"\b(\d{1,2}):(\d{2})()\b",
    )
    for pattern in single:
        match = re.search(pattern, text.rest, re.IGNORECASE)
        if match and valid(match[1], match[2]):
            text.take(pattern)
            hour, minute = int(match[1]), int(match[2] or 0)
            return _resolve(text, hour, minute, match[3], None, day, now), None
    return None, None


def _range(text: _Text, match: re.Match, day: date, now: datetime) -> tuple[int, int]:
    h1, m1, x1, h2, m2, x2 = (
        int(match[1]),
        int(match[2] or 0),
        match[3],
        int(match[4]),
        int(match[5] or 0),
        match[6],
    )
    if x2 and not x1 and h1 <= 12:
        # "6 to 8 pm" is 6 pm, but "11 to 1 pm" has to be 11 am.
        end = _with_meridiem(h2, m2, x2)
        start = max(
            (s for s in (_with_meridiem(h1, m1, "am"), _with_meridiem(h1, m1, "pm")) if s < end), default=None
        )
        if start is None:
            start = _with_meridiem(h1, m1, "pm")
            end += 1440
        return start, end
    span = ((h2 * 60 + m2) - (h1 * 60 + m1)) % 720 or 720
    start = _resolve(text, h1, m1, x1, span, day, now)
    if x2 or h2 > 12:
        end = _with_meridiem(h2, m2, x2) if x2 else h2 % 24 * 60 + m2
        return start, end if end > start else end + 1440
    return start, start + span


def _with_meridiem(hour: int, minute: int, meridiem: str) -> int:
    if hour > 12:
        return hour % 24 * 60 + minute
    return (hour % 12 + (12 if meridiem.lower().startswith("p") else 0)) * 60 + minute


def _resolve(
    text: _Text, hour: int, minute: int, meridiem: str | None, span: int | None, day: date, now: datetime
) -> int:
    if meridiem:
        return _with_meridiem(hour, minute, meridiem)
    if hour > 12 or hour == 0:
        return hour % 24 * 60 + minute
    text.guessed.add("time")
    morning, later = _with_meridiem(hour, minute, "am"), _with_meridiem(hour, minute, "pm")
    if text.words & MORNING_WORDS:
        return morning
    if text.words & LATE_WORDS:
        return morning if hour in (10, 11) and "lunch" in text.words else later
    if day == now.date():
        # Prefer the most recent reading that has already finished, then the next one coming up.
        clock, length = now.hour * 60 + now.minute, span or 0
        for candidate in (later, morning):
            if candidate + length <= clock:
                return candidate
        return morning if morning > clock else later
    return morning if 7 <= hour <= 11 else later


def _part_of_day(text: _Text) -> PartOfDay | None:
    for word, part in (("morning", PartOfDay.MORNING), ("afternoon", PartOfDay.AFTERNOON),
                       ("evening", PartOfDay.EVENING), ("night", PartOfDay.EVENING), ("tonight", PartOfDay.EVENING)):  # fmt: skip
        if word in text.words:
            return part
    return None


def _foods(text: _Text, category: Category) -> list[str]:
    pattern = r"\b(had|ate|eating)\s+(?:the\s+|a\s+|an\s+|some\s+)?(.+?)(?=$|[¦.;]|,(?!\s*\w+\s*(?:,|and\b))|\b(?:with|at|on|for|in)\b)"
    match = re.search(pattern, text.rest, re.IGNORECASE)
    if not match:
        return []
    names = [
        n
        for n in (
            _tidy(re.sub(r"^(?:the|some|an?)\s+", "", p.strip(), flags=re.I))
            for p in re.split(r",|\band\b|&", match[2])
        )
        if n
    ]
    if any(set(n.lower().split()) & MEALS for n in names) or (
        match[1].lower() == "had" and category != Category.FOOD
    ):
        return []
    text.rest = text.rest[: match.start()] + CUT + text.rest[match.end() :]
    return [_capital(n) for n in names]


def _people(text: _Text) -> list[str]:
    match = text.take(
        r"\bwith\s+(.+?)(?=$|[¦.;]|,\s*¦|\b(?:at|in|on|for|from|had|ate|to|watching|before|after|near|around)\b)"
    )
    if not match:
        return []
    names = []
    for raw in re.split(r",|\band\b|&", match[1]):
        name = _tidy(raw)
        if name and name.lower() not in NOT_NAMES and len(name.split()) <= 3:
            names.append(name if name != name.lower() else name.title())
    return names


def _place(text: _Text) -> str | None:
    match = text.take(
        r"\b(?:at|in|near)\s+(?!the\s*¦)(.+?)(?=$|[¦.;]|,(?!\s*[A-Z])|\b(?:with|on|for|from|had|ate|and)\b)"
    )
    if not match:
        return None
    name = _tidy(re.sub(r"^the\s+", "", match[1], flags=re.I))
    return (name if name != name.lower() else name.title()) or None


def _title(text: _Text, activity: str | None, category: Category) -> str:
    title = _tidy(re.sub(r"\s*¦\s*", " ", text.rest))
    title = re.sub(
        r"^(?:i\s+)?(?:went\s+(?:for|to)\s+|had\s+|did\s+|have\s+|got\s+)?(?:an?\s+|the\s+|my\s+|some\s+)?",
        "",
        title,
        flags=re.I,
    )
    if activity == "run":
        title = re.sub(r"^(?:ran|running|jogged|jog)\b", "run", title, flags=re.I)
    if not title:
        text.guessed.add("title")
        title = activity or ("meal" if category == Category.FOOD else "something")
    return _capital(title)


def _tidy(words: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"\s+,", ",", words)).strip(" ,.-¦&")


def _capital(words: str) -> str:
    return words[:1].upper() + words[1:]
