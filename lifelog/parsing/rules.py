"""Quick add without a model: instant, private and offline.

Each step takes what it recognises out of the text and leaves CUT behind, so a later step cannot read
the same words twice and a phrase stops where a time or date used to be.
"""

import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from lifelog.parsing.draft import Draft, DraftChapter, DraftEntry, DraftStop, DraftTask, Repeat
from lifelog.vocabulary import BUILT_IN, MEALS, Category, CategoryWords, PartOfDay, Status

CUT = " ¦ "
MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
WEEKDAYS = "monday tuesday wednesday thursday friday saturday sunday".split()
MONTH = r"(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?"
DAY_NUMBER = r"(\d{1,2})(?:st|nd|rd|th)?"
CLOCK = r"(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?"
NOT_A_CLOCK = r"(?![\d:.]*\d|\s*(?:km|k\b|mi\b|miles|m\b|min|h\b|hr|hour|pages?|people|reps|sets|times|%|kg))"
ARROW = r"(?:->|→)"
MEAL_WORDS = set(MEALS.split())
# A trip named after one of these is an occasion, not a destination.
OCCASIONS = set(
    "trip holiday holidays vacation break wedding honeymoon visit home family parents birthday anniversary festival "
    "christmas diwali marathon training course conference workshop exams leave retreat chapter offsite".split()
)
NOT_NAMES = {"the", "a", "an", "my", "me", "some", "everyone", "friends", "family"}

ACTIVITIES = {
    "run": "run ran running jog jogged marathon",
    "gym": "gym workout",
    "hike": "hike hiked hiking",
    "swim": "swim swam",
    "cycle": "cycling cycled",
    "walk": "walk walked",
}
MORNING_WORDS = {"morning", "breakfast", "sunrise", "dawn"}
SPEAKER = r"(?:i'?m|i am|we'?re|we are|i|just|now|ok|okay|finally)"
TO_DO = r"^(?:to-?\s?do|remind me(?: to)?|remember to|don'?t forget to|(?:i\s+)?(?:need to|have to|must|should|gotta|got to))\b[\s:,-]*"
# "Change bike oil" is an errand. "Call with Sam" and "book club" aren't.
ERRAND = (
    r"^(?:change|get|buy|call(?! (?:with|for|from)\b)|fix|book(?! club)|renew|pay|order|send|return|schedule|cancel|submit|email|"
    r"replace|repair|wash|collect|pick up|drop off|find|clean)\s+\w"
)
# "Back workout" is an entry, so a bare "back" has to stand alone.
FINISHED = (
    rf"^(?:(?:{SPEAKER}|got|reached|came)[\s,]+)+(?:back|home|done)\b(?:\s+(?:home|now)\b)*(?:\s+(?:from|with)\b[^,.;]*)?"
    r"|^back\b(?:\s+(?:home|now)\b)*(?:\s+from\b[^,.;]*)?(?=\s*(?:$|[,.;]))"
)
STARTED = rf"^(?:{SPEAKER}\s+)*(?:going|heading|stepping|off to|leaving|starting|started|boarding)\b|\bnow$"
DID = r"(?:had|ate|met|saw|watched|went|bought|did|played|visited|walked|drove|picked|got)"
# Words that mean it already happened. "Got" and "bought tickets" are left out: they can point ahead.
PAST = (
    r"\b(?:had|ate|met|saw|watched|went|did|played|visited|walked|drove|flew|ran|hiked|stayed|travell?ed|toured|"
    r"attended|came|was|were|took|spent|celebrated|bought(?!.*\btickets?\b))\b"
)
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
    def parse(self, text: str, *, now: datetime, day: date, known: list[CategoryWords] = BUILT_IN) -> Draft:
        text = " ".join(text.replace("–", "-").replace("—", "-").replace("’", "'").split())
        if cue := re.match(TO_DO, text, re.IGNORECASE):
            task = _task(text[cue.end() :], now)
            return Draft(tasks=[task] if task else [])
        if cue := re.match(FINISHED, text, re.IGNORECASE):
            rest = text[cue.end() :].strip(" ,")
            end = None
            if clock := re.match(rf"^(?:at|by|around)\s+{CLOCK}(?!\w){NOT_A_CLOCK}", rest, re.I):
                end = _times(_Text(clock[0], set()), day, now)[0]
                if end is not None:
                    rest = rest[clock.end() :]
            rest = re.sub(r"^(?:[\s,.;]|and\b)+", "", rest, flags=re.I)
            rest = re.sub(rf"(?:,\s*(?:and\s+)?|\s+and\s+)(?={DID}\b)", " then ", rest, flags=re.I)
            return Draft(entries=_entries(rest, now, day, known), finished=True, finish_min=end)
        if re.match(ERRAND, text, re.IGNORECASE) and _still_to_do(text, now):
            return Draft(tasks=[task] if (task := _task(text, now)) else [])
        if chapter := _chapter(text, now.date()):
            return Draft(chapter=chapter)
        return Draft(entries=_entries(text, now, day, known))


def guess_category(words: str, known: list[CategoryWords]) -> str:
    """The category of the first word any category claims. One a person added beats a built-in one."""
    lookup = {
        word: c.key
        for c in known
        if c.key != Category.OTHER
        for word in re.findall(r"[^\W\d_]+", f"{c.name} {c.words}".lower())
    }
    return next((lookup[w] for w in re.findall(r"[^\W\d_]+", words.lower()) if w in lookup), Category.OTHER)


def _entries(text: str, now: datetime, day: date, known: list[CategoryWords]) -> list[DraftEntry]:
    parts = re.split(r"\s*(?:,\s*)?\b(?:and then|then|followed by|after that)\b\s*|\s*;\s*", text, flags=re.I)
    entries: list[DraftEntry] = []
    for part in parts:
        if not re.search(r"\w", part):
            continue
        entry, said_day = _entry(part, now, day, known)
        if entries and not said_day:
            # "ran on Tuesday, then coffee" means coffee on Tuesday too.
            entry, _ = _entry(part, now, entries[-1].day, known)
            entry.guessed = sorted({*entry.guessed, "day"})
        entries.append(entry)
    return entries


def _still_to_do(words: str, now: datetime) -> bool:
    """No clock time, and no day that has passed. A bare weekday counts as the next one."""
    text = _Text(words, set(re.findall(r"[a-z]+", words.lower())))
    if re.search(r"\b(?:yesterday|ago|last|this morning)\b", words, re.I):
        return False
    return _times(text, now.date(), now)[0] is None


def _task(words: str, now: datetime) -> DraftTask | None:
    """Something still to do, so "on Sunday" is the Sunday coming up."""
    today = now.date()
    words = re.sub(r"^remind me(?: to)?\s+", "", words, flags=re.I)
    text = _Text(words, set(re.findall(r"[a-z]+", words.lower())))
    repeat = None
    if rule := text.take(
        r"\bevery\s+(?:(\d{1,3}|two|three|four|six)\s+)?(day|week|month|year)s?\b(\s+after (?:completion|service|finishing|i finish))?"
    ):
        n = {"two": "2", "three": "3", "four": "4", "six": "6"}.get((rule[1] or "").lower(), rule[1] or "1")
        if 1 <= int(n) <= 365:
            repeat = Repeat(unit=rule[2].lower(), every=int(n), basis="completed" if rule[3] else "scheduled")
    elif rule := text.take(r"\b(daily|weekly|monthly|yearly)\b"):
        repeat = Repeat(
            unit={"daily": "day", "weekly": "week", "monthly": "month", "yearly": "year"}[rule[1].lower()]
        )
    day, said = _day(text, today, today)
    if (
        said
        and day < today
        and text.words.intersection({*WEEKDAYS, "mon", "tue", "tues", "wed", "thu", "thur", "thurs", "fri"})
    ):
        day += timedelta(days=7)
    at = _times(text, day, now)[0]
    if at is not None and not said and at < now.hour * 60 + now.minute:
        day += timedelta(days=1)
    title = re.sub(r"^to\s+", "", _tidy(re.sub(r"\s*¦\s*", " ", text.rest)), flags=re.I)
    if not title and at is None:
        return None
    return DraftTask(
        title=_capital(title or "Reminder")[:160],
        day=day if said or at is not None or repeat else None,
        reminder_day=day if at is not None else None,
        reminder_min=at,
        repeat=repeat,
    )


def _nearest(day_number: int, month: int, year: int | None, today: date, past: bool = False) -> date | None:
    """A date with no year means whichever year puts it closest to today, or the last one if it's in the past."""
    options = []
    # Four years back always reaches a 29 February.
    for candidate in [year] if year else range(today.year - (4 if past else 1), today.year + 2):
        try:
            found = date(candidate, month, day_number)
        except ValueError:
            continue
        if year or not past or found <= today:
            options.append(found)
    return min(options, key=lambda d: abs((d - today).days), default=None)


def _month(name: str) -> int:
    return MONTHS.index(name[:3].lower()) + 1


def _span(
    first: tuple[int, int], last: tuple[int, int], year: int | None, today: date, past: bool
) -> tuple[date, date] | None:
    """The start and end of "28 March to 6 April". A trip that is under way has started, but not ended."""
    end = _nearest(*last, year, today)
    if end is None:
        return None
    for ends in (end, _nearest(*last, None, today, past=True) if past and not year else None):
        if ends is None:
            continue
        for candidate_year in (ends.year, ends.year - 1):
            try:
                start = date(candidate_year, first[1], first[0])
            except ValueError:
                return None
            if start <= ends:
                break
        if start >= ends:
            return None
        if year or not past or start <= today:
            return start, ends
    return None


def _chapter(text: str, today: date) -> DraftChapter | None:
    forms = [
        (
            rf"\b(?:(?:from|on|during)\s+)?{DAY_NUMBER}\s*(?:{MONTH})?\s*(?:-|to|until|till)\s*{DAY_NUMBER}\s+{MONTH}(?:\s+(\d{{4}}))?",
            (1, 2, 3, 4),
        ),
        (
            rf"\b(?:(?:from|on|during)\s+)?{MONTH}\s+{DAY_NUMBER}\s*(?:-|to|until|till)\s*(?:{MONTH}\s+)?{DAY_NUMBER}\b(?:,?\s+(\d{{4}}))?",
            (2, 1, 4, 3),
        ),
    ]
    for pattern, (d1, m1, d2, m2) in forms:
        match = re.search(pattern, text, re.IGNORECASE)
        if not match:
            continue
        year = int(match[5]) if match[5] else None
        first, last = match[m1] or match[m2], match[m2] or match[m1]
        span = _span(
            (int(match[d1]), _month(first)),
            (int(match[d2]), _month(last)),
            year,
            today,
            past=bool(re.search(PAST, text, re.I)),
        )
        if span is None:
            return None
        start, end = span
        before, after = text[: match.start()], text[match.end() :]
        rest = _Text(f"{before}{CUT}{after}", set())
        # "with Robin, Oslo then Bergen": a list joined by "then" is stops, not more people.
        route = rest.take(rf"(?:^|[,¦])\s*([^,¦]+(?:\s*(?:\bthen\b|{ARROW})\s*[^,¦]+)+)\s*$")
        people = _people(rest)
        title, *others = [p for p in (_tidy(p) for p in re.split(r"[¦,]", rest.rest)) if p] or ["New chapter"]
        named = title
        title = re.sub(
            r"^(?:(?:i|we)\s+)?(?:(?:went on|took|had)\s+)?(?:(?:a|my|our|the)\s+)?"
            r"(?:trip to|visit to|went to|visited|going to|was in|were in|stayed in)\s+",
            "",
            title,
            flags=re.I,
        )
        if route:
            others.append(route[1])
        names = [_tidy(n) for o in others for n in re.split(rf"\bthen\b|\band\b|{ARROW}", o, flags=re.I)]
        names = [n for n in names if n]
        place = _destination(title, said=title != named)
        return DraftChapter(
            title=_capital(title),
            start_day=start,
            end_day=end,
            place=place,
            people=people,
            stops=_split_evenly([_capital(n) for n in names], start, end),
            guessed=[
                "type",
                *(["stops"] if names else []),
                *([] if year else ["year"]),
                *(["place"] if place else []),
            ],
        )
    return None


def _destination(title: str, said: bool) -> str | None:
    """Where "Norway", "went to Norway" and "winter break in Norway" go. "Sam's wedding" doesn't say."""
    if inside := re.search(r"\b(?:in|at)\s+(.+)$", title, re.I):
        title, said = inside[1], True
    words = re.findall(r"[^\W\d_]+", title)
    if not words or OCCASIONS & {w.lower() for w in words} or re.search(r"\d|'s\b", title):
        return None
    if not said and not all(w[0].isupper() for w in words):
        return None
    return title if title != title.lower() else title.title()


def _split_evenly(names: list[str], start: date, end: date) -> list[DraftStop]:
    nights = (end - start).days
    if not names or len(names) > max(nights, 1):
        return []
    edges = [start + timedelta(days=round(i * nights / len(names))) for i in range(len(names) + 1)]
    return [DraftStop(title=n, start_day=edges[i], end_day=edges[i + 1]) for i, n in enumerate(names)]


def _entry(
    part: str, now: datetime, default_day: date, known: list[CategoryWords]
) -> tuple[DraftEntry, bool]:
    text = _Text(part, set(re.findall(r"[a-z]+", part.lower())))
    day, said_day = _day(text, now.date(), default_day, past=bool(re.search(PAST, part, re.I)))
    category = guess_category(text.rest, known)
    text.guessed.add("category")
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
    clock = now.hour * 60 + now.minute
    status = Status.HAPPENED
    if day > now.date() or (day == now.date() and start is not None and start > clock):
        status = Status.PLANNED
    elif (
        day == now.date() and end is None and not duration and not distance and re.search(STARTED, part, re.I)
    ):
        status, part_of_day = Status.ONGOING, None
        if start is None:
            start = clock
            text.guessed.add("time")
        title = re.sub(rf"^(?:{SPEAKER}\s+)+|^(?:starting|started)\s+|\s*\bnow$", "", title, flags=re.I)
        title = _capital(re.sub(r"^(?:starting|started)\s+", "", title, flags=re.I)) or "Something"
    entry = DraftEntry(
        title=title[:160], category=category, activity=activity, day=day, start_min=start, end_min=end,
        duration_min=duration, part_of_day=part_of_day, distance_km=distance, place=place, people=people,
        foods=foods, status=status, guessed=sorted(text.guessed),
    )  # fmt: skip
    return entry, said_day


def _day(text: _Text, today: date, default: date, past: bool = False) -> tuple[date, bool]:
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
            year = int(match[3]) if match[3] else None
            found = _nearest(int(match[d]), _month(match[m]), year, today, past)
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


def _foods(text: _Text, category: str) -> list[str]:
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
    if any(set(n.lower().split()) & MEAL_WORDS for n in names) or (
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


def _title(text: _Text, activity: str | None, category: str) -> str:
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
