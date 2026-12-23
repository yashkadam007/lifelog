"""The same events, viewed through several screens."""

from sqlalchemy import select

from lifelog.db.models import Entry, Log
from lifelog.db.session import unit_of_work


def test_one_history_across_reports(api, add):
    def chapter(title, start, end, **fields):
        reply = api.post(
            "/api/chapters",
            json=dict(
                title=title, start_day=start, end_day=end, people=["Guest"], place="Northfield", **fields
            ),
        )
        assert reply.status_code == 201
        return reply.json()["id"]

    outer = chapter("Break", "2026-11-04", "2026-11-07", type="trip")
    chapter("Stop", "2026-11-05", "2026-11-06", type="trip", parent_id=outer)
    chapter("Weekend", "2026-11-06", "2026-11-08", type="home")
    chapter("Later", "2026-11-10", "2026-11-15", type="trip")
    gone = add("Removed", day="2026-11-01", people=["Guest"], place="Northfield", duration_min=100)
    api.delete("/api/entries/" + gone["id"])
    with unit_of_work() as db:
        assert len(db.scalars(select(Log)).all()) == 4
        assert not db.scalars(select(Entry.id)).all()
    for query in ("Guest", "Northfield", "How many days with Guest in November?"):
        result = api.get("/api/search", params={"q": query}).json()
        assert (result["count"], result["days"], result["first_day"], result["last_day"]) == (
            2,
            5,
            "2026-11-04",
            "2026-11-08",
        )
        assert result["summary"]["people"] == [["Guest", 2]]
        assert all(c["title"] != "Later" for c in result["chapters"])
    person = api.get("/api/people/Guest").json()
    place = api.get("/api/atlas").json()["places"][0]
    year = api.get("/api/year?year=2026").json()
    assert person["trip_days"] == place["days"] == year["days_away"] == 5
    assert person["minutes"] == place["minutes"] == year["summary"]["logged_minutes"] == 0
    assert person["trips"] == place["trips"] == 2
    week = api.get("/api/range?start=2026-11-02&end=2026-11-08").json()["summary"]
    assert week["people"] == [["Guest", 2]] and week["logged_days"] == 5
    assert api.get("/api/day?day=2026-11-05").json()["summary"]["trips"] == 1
    assert api.get("/api/day?day=2026-11-11").json()["summary"]["trips"] == 0
    assert api.post("/api/drafts", json={"text": "lunch at Northfield"}).json()["visits"] == [2]
    visit = add("Lunch", place="Northfield", duration_min=30)
    detail = api.get("/api/entries/" + visit["id"]).json()
    assert (detail["visit_count"], detail["first_visit"]) == (3, "2026-11-04")


def test_pinned_outside_dates_is_visible_from_both_sides(api, add):
    entry = add("Walk", day="2026-01-01")
    cid = api.post("/api/chapters", json=dict(title="Later", type="habit", start_day="2026-11-01")).json()[
        "id"
    ]
    path = f"/api/chapters/{cid}/entries/{entry['id']}"
    assert api.put(path, json={"included": True}).is_success
    assert api.get("/api/chapters").json()["chapters"][0]["summary"]["entries"] == 1
    assert api.get("/api/entries/" + entry["id"]).json()["chapters"][0]["id"] == cid
    api.delete("/api/entries/" + entry["id"])
    assert not api.get("/api/chapters/" + cid).json()["entries"]
    api.post("/api/entries/" + entry["id"] + "/restore")
    assert api.get("/api/chapters/" + cid).json()["entries"][0]["id"] == entry["id"]


def test_response_fields_match_web_types():
    """Catch changes to report responses that TypeScript alone cannot see."""
    import re
    from pathlib import Path

    from lifelog.api import schemas

    source = Path("web/lib/types.ts").read_text()
    for model, name in (
        (schemas.EntryOut, "Entry"),
        (schemas.ChapterOut, "Chapter"),
        (schemas.SummaryOut, "Summary"),
        (schemas.DayOut, "DayView"),
        (schemas.RangeOut, "RangeView"),
        (schemas.ResultsOut, "SearchResults"),
        (schemas.YearOut, "YearView"),
        (schemas.PlaceCardOut, "PlaceCard"),
        (schemas.PersonCardOut, "PersonCard"),
    ):
        body = source.split(f"export interface {name} {{", 1)[1]
        body = re.sub(r"\{[^{}]*\}", "object", body.split("export ", 1)[0]).split("}", 1)[0]
        keys = {part.split(":")[0].strip() for part in body.split(";") if ":" in part}
        assert keys == set(model.model_fields), name
