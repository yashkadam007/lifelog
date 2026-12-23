"""Quick add's rules, on the kind of sentence people type. "Now" is Monday 9 Nov 2026, 5 PM."""

from datetime import date, datetime

import pytest

from lifelog.parsing.rules import RulesParser
from lifelog.vocabulary import BUILT_IN, CategoryWords

NOW = datetime(2026, 11, 9, 17, 0)


def parse(text, now=NOW, day=None):
    return RulesParser().parse(text, now=now, day=day or now.date())


def one(text, **kw):
    entries = parse(text, **kw).entries
    assert len(entries) == 1, entries
    return entries[0]


def hm(minutes):
    return None if minutes is None else f"{minutes // 60}:{minutes % 60:02}"


@pytest.mark.parametrize(
    ("text", "title", "day", "start", "end"),
    [
        ("gym 6 to 8 this morning", "Gym", "11-09", "6:00", "8:00"),
        ("gym 6 to 8", "Gym", "11-09", "6:00", "8:00"),
        ("gym yesterday 6-8pm", "Gym", "11-08", "18:00", "20:00"),
        ("lunch 12:30 to 2", "Lunch", "11-09", "12:30", "14:00"),
        ("lunch 11 to 1", "Lunch", "11-09", "11:00", "13:00"),
        ("meeting 11 to 1 pm", "Meeting", "11-09", "11:00", "13:00"),
        ("dinner at 8", "Dinner", "11-09", "20:00", None),
        ("movie last night 11 to 12:40", "Movie", "11-08", "23:00", "24:40"),
        ("call from 14:00 to 15:30", "Call", "11-09", "14:00", "15:30"),
        ("flight on 4 Nov 9:15 am to 12:30 pm", "Flight", "11-04", "9:15", "12:30"),
        ("morning run 6:30 to 7:45", "Morning run", "11-09", "6:30", "7:45"),
        ("between 3 and 4 nap", "Nap", "11-09", "15:00", "16:00"),
        ("night shift 10 pm to 6 am yesterday", "Night shift", "11-08", "22:00", "30:00"),
        ("evening walk 6 to 7 pm yesterday", "Evening walk", "11-08", "18:00", "19:00"),
        ("read for an hour", "Read", "11-09", None, None),
    ],
)
def test_time(text, title, day, start, end):
    e = one(text)
    assert (e.title, e.day.strftime("%m-%d"), hm(e.start_min), hm(e.end_min)) == (title, day, start, end)


def test_duration_without_a_start_is_not_given_one():
    e = one("ran 15 km for 2 hours on Tuesday")
    assert (e.title, e.activity, e.category) == ("Run", "run", "exercise")
    assert (e.day, e.distance_km, e.duration_min) == (date(2026, 11, 3), 15, 120)
    assert e.start_min is None and e.end_min is None
    assert "day" not in e.guessed


def test_the_whole_dinner():
    e = one("Dinner at Old Mill with Alex and Kim 8 to 10:30, had the veg soup")
    assert (e.title, e.place, e.people, e.foods) == ("Dinner", "Old Mill", ["Alex", "Kim"], ["Veg soup"])
    assert (hm(e.start_min), hm(e.end_min)) == ("20:00", "22:30")
    assert "time" in e.guessed and e.status == "planned"


@pytest.mark.parametrize(
    ("text", "people"),
    [
        ("lunch with Mum", ["Mum"]),
        ("walk with alex and kim at city park", ["Alex", "Kim"]),
        ("coffee with friends", []),
        ("movie with Lee, Alex and Kim yesterday", ["Lee", "Alex", "Kim"]),
    ],
)
def test_people(text, people):
    assert one(text).people == people


@pytest.mark.parametrize(
    ("text", "minutes"),
    [
        ("read 1.5 hours", 90),
        ("yoga 45 min", 45),
        ("study 1h 30m", 90),
        ("nap half an hour", 30),
        ("call for about 20 minutes", 20),
    ],
)
def test_duration(text, minutes):
    assert one(text).duration_min == minutes


def test_numbers_that_are_not_times_or_distances():
    assert one("read 40 pages").start_min is None
    assert one("ran 8.5 km at 12 kmph").start_min is None
    assert one("spent ₹5k on shoes").distance_km is None
    assert one("bench press 3 to 5 reps").start_min is None


def test_several_things_share_the_day_said_first():
    run, coffee = parse("ran 12 km this morning then coffee with Sam at Corner Cafe").entries
    assert (run.distance_km, run.part_of_day) == (12, "morning")
    assert (coffee.title, coffee.people, coffee.place) == ("Coffee", ["Sam"], "Corner Cafe")
    a, b = parse("ran 5k yesterday, then dinner at 8").entries
    assert a.day == b.day == date(2026, 11, 8)
    assert "day" in b.guessed


def test_start_and_length_make_an_end():
    e = one("gym at 6 am for 90 minutes")
    assert (hm(e.start_min), hm(e.end_min), e.duration_min) == ("6:00", "7:30", None)


def test_dates_without_a_year_take_the_nearest_one():
    assert one("hike on 28 Dec", now=datetime(2027, 1, 3, 9, 0)).day == date(2026, 12, 28)
    assert one("hike on 28 Dec 2023").day == date(2023, 12, 28)
    assert one("flight on 2 January", now=datetime(2026, 12, 30, 9, 0)).status == "planned"


DECEMBER = datetime(2026, 12, 23, 13, 0)


def test_past_tense_never_lands_in_the_future():
    seen = one("went to the dentist 3 May", now=DECEMBER)
    assert (seen.day, seen.status, "day" in seen.guessed) == (date(2026, 5, 3), "happened", True)
    assert one("dentist 3 May", now=DECEMBER).day == date(2027, 5, 3)
    assert one("went to the dentist 3 May 2025", now=DECEMBER).day == date(2025, 5, 3)
    assert one("went hiking 29 Feb", now=DECEMBER).day == date(2024, 2, 29)
    assert one("bought tickets for the play on 2 May", now=DECEMBER).day == date(2027, 5, 2)


@pytest.mark.parametrize(
    ("text", "start", "end"),
    [
        ("went to Norway 28 March to 6 April", date(2026, 3, 28), date(2026, 4, 6)),
        ("I went to Norway, from 28 March to 6 April", date(2026, 3, 28), date(2026, 4, 6)),
        ("we went on a trip to Norway from Mar 28 - Apr 6", date(2026, 3, 28), date(2026, 4, 6)),
        ("Norway 28 March to 6 April", date(2027, 3, 28), date(2027, 4, 6)),
        ("went to Norway 28 March to 6 April 2024", date(2024, 3, 28), date(2024, 4, 6)),
        ("went to Norway 28 Dec to 3 Jan", date(2025, 12, 28), date(2026, 1, 3)),
        ("went to Norway 20 to 28 Dec", date(2026, 12, 20), date(2026, 12, 28)),
    ],
)
def test_a_trip_takes_its_year_from_the_tense(text, start, end):
    chapter = parse(text, now=DECEMBER).chapter
    assert (chapter.title, chapter.start_day, chapter.end_day, chapter.stops) == ("Norway", start, end, [])


@pytest.mark.parametrize(
    ("text", "place"),
    [
        ("Norway 12-26 Oct with Robin", "Norway"),
        ("went to new york 12-26 Oct", "New York"),
        ("Winter break in Pune 12-26 Oct", "Pune"),
        ("winter break 12-26 Oct", None),
        ("Sam's wedding 12-14 Oct", None),
        ("went to visit parents 12-14 Oct", None),
        ("exam prep 12-26 Oct", None),
    ],
)
def test_where_a_trip_went(text, place):
    chapter = parse(text).chapter
    assert (chapter.place, "place" in chapter.guessed) == (place, place is not None)


def test_a_range_of_days_is_a_chapter():
    chapter = parse("Norway 12–26 Oct with Robin, Oslo then Bergen").chapter
    assert (chapter.title, chapter.start_day, chapter.end_day) == (
        "Norway",
        date(2026, 10, 12),
        date(2026, 10, 26),
    )
    assert chapter.people == ["Robin"]
    assert [(s.title, s.start_day.day, s.end_day.day) for s in chapter.stops] == [
        ("Oslo", 12, 19),
        ("Bergen", 19, 26),
    ]
    across = parse("Goa 28 Dec to 3 Jan", now=datetime(2027, 1, 10, 9, 0)).chapter
    assert (across.start_day, across.end_day) == (date(2026, 12, 28), date(2027, 1, 3))
    assert parse("trip to Goa Mar 10-15").chapter.title == "Goa"
    friends = parse("Goa 10-15 Mar with Alex, Kim and Noor").chapter
    assert (friends.people, friends.stops) == (["Alex", "Kim", "Noor"], [])


@pytest.mark.parametrize(
    "text",
    ["¦", "...", "99 to 99", "31 Feb dinner", "at at at", "with", "2026-13-45 x", "24 to 24", "0 to 0 km"],
)
def test_odd_input_never_crashes(text):
    parse(text)


@pytest.mark.parametrize(
    "text, title, day",
    [
        ("todo change bike oil", "Change bike oil", None),
        ("need to get painting framed on Sunday", "Get painting framed", "2026-11-15"),
        ("to do: call the bank tomorrow", "Call the bank", "2026-11-10"),
        ("to do: call the bank today", "Call the bank", "2026-11-09"),
        ("to do: today call the bank", "Call the bank", "2026-11-09"),
        ("to do: call the bank", "Call the bank", None),
        ("remind me to renew passport on 20 Dec", "Renew passport", "2026-12-20"),
        ("change bike oil", "Change bike oil", None),
        ("get painting framed on saturday", "Get painting framed", "2026-11-14"),
    ],
)
def test_todos(text, title, day):
    draft = RulesParser().parse(text, now=NOW, day=NOW.date())
    assert [(t.title, t.day and str(t.day)) for t in draft.tasks] == [(title, day)]
    assert not draft.entries


@pytest.mark.parametrize(
    "text, title, start",
    [
        ("going out", "Going out", 1020),
        ("I'm going out now", "Going out", 1020),
        ("started work at 9", "Work", 540),
        ("at the gym now", None, 1020),
    ],
)
def test_things_in_progress(text, title, start):
    (entry,) = RulesParser().parse(text, now=NOW, day=NOW.date()).entries
    assert (entry.status, entry.start_min, entry.end_min) == ("ongoing", start, None)
    assert title is None or entry.title == title


@pytest.mark.parametrize(
    "text",
    [
        "going out tomorrow",
        "going to the lake 3 to 4",
        "back workout 6 to 7",
        "started a book yesterday",
        "call with Sam",
        "call mum at 6 pm yesterday",
    ],
)
def test_not_in_progress(text):
    draft = RulesParser().parse(text, now=NOW, day=NOW.date())
    assert draft.entries and not draft.finished and all(e.status != "ongoing" for e in draft.entries)


@pytest.mark.parametrize(
    "text, titles",
    [
        ("I'm back", []),
        ("back home now", []),
        (
            "ok I'm back from the market, bought shoes and had dinner with Sam at Old Mill",
            ["Bought shoes", "Dinner"],
        ),
        ("got home. Watched a movie", ["Watched a movie"]),
    ],
)
def test_coming_back(text, titles):
    draft = RulesParser().parse(text, now=NOW, day=NOW.date())
    assert draft.finished and [e.title for e in draft.entries] == titles


def test_a_persons_own_category_wins():
    known = [*BUILT_IN, CategoryWords("football", "Football", "futsal")]
    parse = lambda text: RulesParser().parse(text, now=NOW, day=NOW.date(), known=known).entries[0].category  # noqa: E731
    assert (parse("football with Sam"), parse("futsal"), parse("badminton")) == (
        "football",
        "football",
        "exercise",
    )
