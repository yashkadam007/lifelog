"""Reads a search such as "every run over 15 km" into filters. Runs here; a search is never sent anywhere."""

import re
from calendar import monthrange
from dataclasses import dataclass, field
from datetime import date, timedelta

from lifelog.parsing.rules import ACTIVITIES, WEEKDAYS
from lifelog.vocabulary import CategoryWords

MONTHS = (
    r"(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?"
    r"|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b"
)
ABBREVIATED = "jan feb mar apr may jun jul aug sep oct nov dec".split()
# Handle "workout" as a category and "marathon" as a word.
ACTIVITY_WORDS = {
    form: activity
    for activity, words in ACTIVITIES.items()
    for word in words.split()
    if word not in ("marathon", "workout")
    for form in (word, f"{word}s")
}
FILLER = set(
    "a an the i i've my me we our did do does was were is are have has had been be go went gone going when what where "
    "who which how many much often times time all every any everything anything show find list ever and or of to at in "
    "on with for from by during that there it last latest recent most first entries entry things thing visit visits "
    "visited see saw seen meet met about instead also then spent spend far total".split()
)


@dataclass
class Query:
    completions: bool = False
    words: list[str] = field(default_factory=list)
    category: str | None = None
    activity: str | None = None
    people: list[str] = field(default_factory=list)
    place: str | None = None
    start: date | None = None
    end: date | None = None
    least_km: float | None = None
    most_km: float | None = None
    least_minutes: int | None = None
    most_minutes: int | None = None
    strict: list[str] = field(default_factory=list)
    wants_latest: bool = False  # "when did I last..."


def read_query(
    text: str, *, today: date, people: list[str], places: list[str], categories: list[CategoryWords]
) -> Query:
    query = Query()
    rest = " ".join(text.replace("’", "'").split())
    query.wants_latest = bool(
        re.search(
            r"\b(?:last time|did i last|have i last|latest|most recent|when was (?:my |the )?last(?! (?:week|month|year)))\b",
            rest,
            re.I,
        )
    )

    def take(pattern: str) -> re.Match | None:
        nonlocal rest
        match = re.search(pattern, rest, re.IGNORECASE)
        if match:
            rest = f"{rest[: match.start()]} {rest[match.end() :]}"
        return match

    _amounts(query, take)
    # Names go before dates, so a person called May is found as a person when they are in the log.
    for name in sorted(people, key=len, reverse=True):
        if take(rf"(?<!\w){re.escape(name)}(?:'s)?(?!\w)"):
            query.people.append(name)
    for name in sorted(set(places), key=len, reverse=True):
        if take(rf"(?<!\w){re.escape(name)}(?!\w)"):
            query.place = name
            break
    query.start, query.end = _dates(take, today)
    if take(r"\b(?:tasks?|to[ -]?dos?)\b"):
        query.completions = True
        take(r"\b(?:complete[d]?|finish(?:ed)?|done|tick(?:ed)? off|get done)\b")
    if take(r"\b(?:(?:go|went|going|gone) out|outings?)\b"):
        query.category = "outings"
    if take(r"\bworkouts?\b"):
        query.category = "exercise"
    by_name = {w.lower(): c.key for c in categories for w in (c.name, c.key)}
    for name, key in sorted(by_name.items(), key=lambda x: -len(x[0])):
        if take(rf"(?<!\w){re.escape(name)}(?!\w)"):
            query.category = key
            break
    for word in re.findall(r"[^\W_][\w'-]*", rest.lower()):
        if word in FILLER:
            continue
        if word in ACTIVITY_WORDS and query.activity is None:
            query.activity = ACTIVITY_WORDS[word]
        else:
            query.words.append(word)
    return query


def question(text: str) -> str | None:
    for intent, pattern in (
        ("first", r"\bfirst\b"),
        ("days", r"\bhow many days\b"),
        ("distance", r"\bhow (?:far|many (?:km|kilomet(?:re|er)s))\b"),
        ("duration", r"\bhow (?:much time|long|many hours)\b"),
        ("count", r"\bhow (?:many|often)\b"),
        ("last", r"^when\b"),
    ):
        if re.search(pattern, text.strip(), re.I):
            return intent
    return None


def subject(text: str) -> str:
    return re.sub(r"\bhow many (?:days|hours|km|kilomet(?:re|er)s)\b|\bhow long\b", "", text, flags=re.I)


def follow_up(previous: Query, current: Query) -> None:
    """Reuse omitted filters, replacing the previous period or subject as one unit."""
    if not current.start and not current.end:
        current.start, current.end = previous.start, previous.end
    if not (current.words or current.category or current.activity or current.completions):
        current.completions = previous.completions
        current.words, current.category, current.activity = (
            previous.words,
            previous.category,
            previous.activity,
        )
    if not current.place:
        current.place = previous.place
    if not current.people:
        current.people = previous.people
    if all(
        getattr(current, name) is None for name in ("least_km", "most_km", "least_minutes", "most_minutes")
    ):
        current.least_km, current.most_km = previous.least_km, previous.most_km
        current.least_minutes, current.most_minutes = previous.least_minutes, previous.most_minutes
        current.strict = previous.strict.copy()


def _amounts(query: Query, take) -> None:
    more, less = (
        r"(?:over|above|more than|longer than|at least|beyond)",
        r"(?:under|below|less than|shorter than|at most|within)",
    )
    distance = r"\s*(\d+(?:\.\d+)?)\s*(?:kms?|kilomet(?:er|re)s?|k)\b"
    length = r"\s*(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?)\b"
    if match := take(rf"\b{more}{distance}"):
        query.least_km = float(match[1])
        if not match[0].lower().startswith("at least"):
            query.strict.append("least_km")
    if match := take(rf"\b{less}{distance}"):
        query.most_km = float(match[1])
        if not match[0].lower().startswith(("at most", "within")):
            query.strict.append("most_km")
    if query.least_km is None and query.most_km is None and (match := take(rf"\b{distance[3:]}")):
        # "15 km" on its own means about that far.
        query.least_km, query.most_km = float(match[1]) - 0.5, float(match[1]) + 0.5
    for words, name in ((more, "least_minutes"), (less, "most_minutes")):
        if match := take(rf"\b{words}{length}"):
            if not match[0].lower().startswith(("at most", "within", "at least")):
                query.strict.append(name)
            setattr(query, name, round(float(match[1]) * (60 if match[2].lower().startswith("h") else 1)))


def _dates(take, today: date) -> tuple[date | None, date | None]:
    lead = r"(?:\b(since|after|before|until|in|on|during|from|of|last|this)\s+)?"
    if take(r"\btoday\b"):
        return today, today
    if take(r"\byesterday\b"):
        return today - timedelta(days=1), today - timedelta(days=1)
    if match := take(r"\b(?:in\s+)?(?:the\s+)?(?:last|past)\s+(\d{1,3})\s+(day|week|month|year)s?\b"):
        days = int(match[1]) * {"day": 1, "week": 7, "month": 30, "year": 365}[match[2].lower()]
        return today - timedelta(days=days), today
    if match := take(r"\b(this|last)\s+(week|month|year)\b"):
        return _period(match[2].lower(), today, back=match[1].lower() == "last")
    if match := take(rf"{lead}\b(\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of\s+)?{MONTHS}(?:,?\s+(\d{{4}}))?"):
        month = ABBREVIATED.index(match[3][:3].lower()) + 1
        for year in [int(match[4])] if match[4] else [today.year, today.year - 1]:
            try:
                day = date(year, month, int(match[2]))
            except ValueError:
                continue
            if day <= today or match[4]:
                return _bounded(match[1], day, day)
    if match := take(rf"{lead}\b{MONTHS}(?:,?\s+(\d{{4}}))?"):
        month = ABBREVIATED.index(match[2][:3].lower()) + 1
        year = int(match[3]) if match[3] else today.year - (month > today.month)
        return _bounded(match[1], date(year, month, 1), date(year, month, monthrange(year, month)[1]))
    if match := take(rf"{lead}\b((?:19|20)\d\d)\b"):
        return _bounded(match[1], date(int(match[2]), 1, 1), date(int(match[2]), 12, 31))
    if match := take(rf"\b(?:on|last)\s+({'|'.join(WEEKDAYS)})\b"):
        day = today - timedelta(days=(today.weekday() - WEEKDAYS.index(match[1].lower()) - 1) % 7 + 1)
        return day, day
    return None, None


def _period(unit: str, today: date, *, back: bool) -> tuple[date, date]:
    if unit == "week":
        start = today - timedelta(days=today.weekday() + (7 if back else 0))
        return start, start + timedelta(days=6)
    if unit == "year":
        year = today.year - back
        return date(year, 1, 1), date(year, 12, 31)
    first = today.replace(day=1)
    if back:
        first = (first - timedelta(days=1)).replace(day=1)
    return first, first.replace(day=monthrange(first.year, first.month)[1])


def _bounded(word: str | None, start: date, end: date) -> tuple[date | None, date | None]:
    word = (word or "").lower()
    if word in ("since", "from"):
        return start, None
    if word == "after":
        return end + timedelta(days=1), None
    if word == "before":
        return None, start - timedelta(days=1)
    if word == "until":
        return None, end
    return start, end
