from datetime import date

import pytest

from lifelog.parsing.query import read_query
from lifelog.vocabulary import BUILT_IN

TODAY = date(2026, 11, 9)


def read(text):
    query = read_query(
        text, today=TODAY, people=["Sam", "Mary Ann"], places=["Old Mill", "Riverton"], categories=BUILT_IN
    )
    return {k: (str(v) if isinstance(v, date) else v) for k, v in vars(query).items() if v}


@pytest.mark.parametrize(
    "text, understood",
    [
        ("dinners with Sam", {"words": ["dinners"], "people": ["Sam"]}),
        ("every run over 15 km", {"activity": "run", "least_km": 15, "strict":["least_km"]}),
        ("runs under 5k last year", {"activity": "run", "most_km": 5, "strict":["most_km"], "start": "2025-01-01", "end": "2025-12-31"}),
        ("what did I do in March", {"start": "2026-03-01", "end": "2026-03-31"}),
        ("what did we do in December", {"start": "2025-12-01", "end": "2025-12-31"}),
        ("when did I last go to Riverton?", {"place": "Riverton", "wants_latest": True}),
        ("food at old mill since June 2025", {"category": "food", "place": "Old Mill", "start": "2025-06-01"}),
        ("mary ann in 2024", {"people": ["Mary Ann"], "start": "2024-01-01", "end": "2024-12-31"}),
        ("movies last week", {"words": ["movies"], "start": "2026-11-02", "end": "2026-11-08"}),
        ("gym over 2 hours", {"activity": "gym", "least_minutes": 120, "strict":["least_minutes"]}),
        ("half marathon", {"words": ["half", "marathon"]}),
        ("market on 3 Nov", {"words": ["market"], "start": "2026-11-03", "end": "2026-11-03"}),
        ("before 2025", {"end": "2024-12-31"}),
        ("last 10 days", {"start": "2026-10-30", "end": "2026-11-09"}),
    ],
)  # fmt: skip
def test_reads_a_search(text, understood):
    assert read(text) == understood


@pytest.fixture
def log(add):
    add("Dinner", day="2025-10-21", category="food", start_min=1200, end_min=1305, place="Old Mill, Riverton, Upland",
        people=["Sam"], foods=["Fish thali"])  # fmt: skip
    add("Dinner", day="2026-11-08", category="food", start_min=1200, end_min=1350, place="Old Mill, Riverton, Upland",
        people=["Sam", "Alex"], foods=["Fish thali", "Soup"])  # fmt: skip
    add(
        "Long run",
        day="2026-10-04",
        category="exercise",
        activity="run",
        distance_km=18,
        start_min=360,
        end_min=480,
    )
    add("Walk", day="2026-10-05", people=["Sammy"], place="Riverton, Upland", duration_min=30)
    add("Skipped dinner", day="2026-10-06", status="skipped", people=["Sam"])


def test_search(api, log):
    find = lambda q, **more: api.get("/api/search", params={"q": q, **more}).json()  # noqa: E731
    found = find("dinners with Sam")
    assert [e["day"] for e in found["entries"]] == ["2026-11-08", "2025-10-21"]
    assert (found["first_day"], found["last_day"], found["summary"]["logged_minutes"]) == (
        "2025-10-21",
        "2026-11-08",
        255,
    )
    assert [e["title"] for e in find("run over 15 km")["entries"]] == ["Long run"]
    assert len(find("Upland")["entries"]) == 3  # everything inside it counts
    assert [e["title"] for e in find("soup")["entries"]] == ["Dinner"]
    assert (
        len(find("dinner in 2025")["entries"]) == 1
        and len(find("dinner in 2025", without="when")["entries"]) == 2
    )
    assert find("the")["entries"] == [] and find("zebra")["entries"] == []


def test_year(api, log):
    api.post(
        "/api/chapters",
        json={"title": "Upland", "type": "trip", "start_day": "2026-11-07", "end_day": "2026-11-20"},
    )
    year = api.get("/api/year?year=2026").json()
    assert (year["summary"]["entries"], year["summary"]["trips"], year["days_away"]) == (
        3,
        1,
        3,
    )
    assert year["new_places"] == 0  # Visiting Old Mill in 2025 also counts for its city and region.
    assert year["days"]["2026-11-08"] and "2025-10-21" not in year["days"]
    assert year["years"] == [2025, 2026] and year["people"][0] == {
        "name": "Alex",
        "times": 1,
        "minutes": 150,
        "trip_days": 0,
    }
    assert year["waking_share"] == pytest.approx((60 + 150) / (313 * 960))
    every = api.get("/api/year").json()
    assert {d[:4] for d in every["days"]} == {"2025", "2026"} and every["start"] == "2025-10-21"


def test_months_count_days_from_entries_and_trips_once(api, add):
    trip = {"type": "trip", "people": ["Sam"], "place": "Upland"}
    trip |= {"title": "Away", "start_day": "2026-10-30", "end_day": "2026-11-02"}
    api.post("/api/chapters", json=trip)
    add(day="2026-11-02", people=["Sam"], place="Old Mill, Upland", category="food", foods=["Soup"])
    add(day="2026-11-05", people=["Sam"])
    add(day="2024-11-05", people=["Sam"])
    sam, atlas = api.get("/api/people").json()[0], api.get("/api/atlas").json()
    assert sam["months"][-2:] == [["2026-10", 2], ["2026-11", 3]] and len(sam["months"]) == 12
    places = {c["place"]["name"]: c for c in atlas["places"]}
    assert places["Upland"]["months"][-2:] == [["2026-10", 2], ["2026-11", 2]]
    assert places["Old Mill"]["category"] == "food" and atlas["foods"][0]["usual"] == "Old Mill"


def test_people(api, log):
    cards = api.get("/api/people").json()
    assert [(c["person"]["name"], c["times"], c["minutes"]) for c in cards] == [
        ("Sam", 2, 255),
        ("Alex", 1, 150),
        ("Sammy", 1, 30),
    ]
    sam, sammy = cards[0]["person"]["id"], cards[2]["person"]["id"]
    detail = api.get("/api/people/sam").json()
    assert (detail["also"], detail["places"], detail["months"][-1]) == (
        [["Alex", 1]],
        [["Old Mill", 2]],
        ["2026-11", 1],
    )
    assert len(detail["months"]) == 12 and detail["months"][0][0] == "2025-12"

    assert api.patch(f"/api/people/{sammy}", json={"name": "sam"}).status_code == 422
    api.patch(f"/api/people/{sammy}", json={"relation": "Friend", "note": "Likes tea"})
    merged = api.post(f"/api/people/{sammy}/merge", json={"into": sam}).json()
    assert (merged["name"], merged["relation"], merged["note"]) == ("Sam", "Friend", "Likes tea")
    assert api.get("/api/people/sam").json()["times"] == 3
    assert api.get("/api/people/Sammy").status_code == 404
    assert api.post(f"/api/people/{sam}/merge", json={"into": sam}).status_code == 422


def test_merging_people_who_share_an_entry(api, add):
    entry = add("Lunch", people=["Bob", "Robert"])
    api.post("/api/people/Bob/merge", json={"into": "Robert"})
    assert api.get(f"/api/entries/{entry['id']}").json()["entry"]["people"] == ["Robert"]


def test_atlas(api, log):
    atlas = api.get("/api/atlas").json()
    visits = {c["place"]["name"]: c["visits"] for c in atlas["places"]}
    assert visits == {"Riverton": 3, "Upland": 3, "Old Mill": 2}
    assert [(f["name"], f["times"]) for f in atlas["foods"]] == [("Fish thali", 2), ("Soup", 1)]
    ids = {c["place"]["name"]: c["place"]["id"] for c in atlas["places"]}
    town = api.get(f"/api/places/{ids['Riverton']}").json()
    assert ([p["name"] for p in town["around"]], [c["place"]["name"] for c in town["children"]]) == (
        ["Upland"],
        ["Old Mill"],
    )
    assert (
        api.put(
            f"/api/places/{ids['Upland']}", json={"name": "Upland", "inside": "Riverton, Upland"}
        ).status_code
        == 422
    )
    assert api.post(f"/api/places/{ids['Upland']}/merge", json={"into": ids["Riverton"]}).status_code == 422

    moved = api.put(
        f"/api/places/{ids['Old Mill']}", json={"name": "The Mill", "inside": "Hilltop, Upland"}
    ).json()
    assert moved["path"] == ["The Mill", "Hilltop", "Upland"]
    api.post(f"/api/places/{ids['Old Mill']}/merge", json={"into": ids["Riverton"]})
    assert {c["place"]["name"]: c["visits"] for c in api.get("/api/atlas").json()["places"]} == {
        "Riverton": 3,
        "Upland": 3,
    }


@pytest.fixture
def trips(api):
    """Today is 9 November 2026."""

    def trip(title, start, end, **more):
        body = {"title": title, "type": "trip", "start_day": start, "end_day": end, **more}
        reply = api.post("/api/chapters", json=body)
        assert reply.status_code == 201, reply.text
        return reply.json()["id"]

    stops = [
        {"title": "Lowtown", "start_day": "2026-03-10", "end_day": "2026-03-12"},
        {"title": "Hightown", "start_day": "2026-03-12", "end_day": "2026-03-15"},
    ]
    trip("Spring", "2026-03-10", "2026-03-15", people=["Noor"], place="Norland", stops=stops)
    trip("Lake", "2026-11-08", "2026-11-12", people=["Noor", "Lee"], place="Bluewater, Norland")
    trip("Far away", "2027-02-01", "2027-02-10", people=["Ravi"], place="Farland")


def test_trips_count_for_people(api, trips):
    noor, lee, ravi = api.get("/api/people").json()
    # Two days of the lake so far, and no hours for any of it.
    assert [noor[k] for k in ("times", "minutes", "trips", "trip_days", "last_day")] == [
        0,
        0,
        2,
        8,
        "2026-11-09",
    ]
    assert [c["title"] for c in noor["chapters"]] == ["Lake", "Spring"]
    assert (lee["person"]["name"], lee["trips"]) == ("Lee", 1)
    assert [ravi[k] for k in ("trips", "trip_days", "last_day")] == [0, 0, None]
    assert ravi["chapters"][0]["title"] == "Far away"
    detail = api.get("/api/people/Noor").json()
    assert (detail["first_day"], detail["also"]) == ("2026-03-10", [["Lee", 1]])


def test_trips_and_entries_add_up(api, add, trips):
    add("Lunch", day="2026-03-11", people=["Noor"], place="Norland", duration_min=60)
    noor = api.get("/api/people").json()[0]
    assert [noor[k] for k in ("times", "minutes", "trips", "trip_days")] == [1, 60, 2, 8]
    cards = {c["place"]["name"]: c for c in api.get("/api/atlas").json()["places"]}
    assert [cards["Norland"][k] for k in ("visits", "trips", "days")] == [1, 2, 8]


def test_trips_count_for_places(api, trips):
    cards = {c["place"]["name"]: c for c in api.get("/api/atlas").json()["places"]}
    assert set(cards) == {"Norland", "Lowtown", "Hightown", "Bluewater"}  # not Farland, until the trip begins
    norland = cards["Norland"]
    assert [norland[k] for k in ("visits", "trips", "days", "first_day", "last_day")] == [
        0, 2, 8, "2026-03-10", "2026-11-09",
    ]  # fmt: skip
    detail = api.get(f"/api/places/{norland['place']['id']}").json()
    assert detail["people"] == [["Noor", 2], ["Lee", 1]]
    assert [c["title"] for c in detail["chapters"]] == ["Lake", "Hightown", "Lowtown", "Spring"]
    into = cards["Bluewater"]["place"]["id"]
    api.post(f"/api/places/{cards['Lowtown']['place']['id']}/merge", json={"into": into})
    assert [c["title"] for c in api.get(f"/api/places/{into}").json()["chapters"]] == ["Lake", "Lowtown"]


def test_trips_count_in_the_year(api, add, trips):
    add("Coffee", day="2026-11-02", people=["Lee"], place="Norland", duration_min=30)
    year = lambda y: api.get("/api/year", params={"year": y} if y else {}).json()  # noqa: E731
    found = year(2026)
    # Norland, Lowtown, Hightown and Bluewater. Farland waits until the trip begins.
    assert (found["new_places"], found["days_away"]) == (4, 8)
    assert [(p["name"], p["minutes"], p["trip_days"]) for p in found["people"]] == [
        ("Lee", 30, 2),
        ("Noor", 0, 8),
    ]
    old = {
        "title": "Old",
        "type": "trip",
        "start_day": "2024-12-30",
        "end_day": "2025-01-02",
        "place": "Farland",
    }
    api.post("/api/chapters", json={**old, "people": ["Noor"]})
    assert (year(2025)["days_away"], year(2025)["people"][0]["trip_days"], year(2025)["new_places"]) == (
        2,
        2,
        0,
    )
    assert (year(None)["days_away"], year(None)["new_places"]) == (12, 5)


def test_splitting_or_counting_both(api, add):
    add("Run", category="exercise", start_min=360, end_min=420)
    add("Audiobook", category="learning", start_min=360, end_min=420)
    share = lambda: api.get("/api/year?year=2026").json()["summary"]  # noqa: E731
    assert share()["category_minutes"] == {"exercise": 30, "learning": 30}
    api.patch("/api/preferences", json={"overlap": "both"})
    assert share()["category_minutes"] == {"exercise": 60, "learning": 60} and share()["logged_minutes"] == 60
