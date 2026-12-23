import pytest


@pytest.fixture
def chapter(api):
    def _chapter(title, start, end, type="trip", **more):
        body = {"title": title, "type": type, "start_day": start, "end_day": end, **more}
        reply = api.post("/api/chapters", json=body)
        assert reply.status_code == 201, reply.text
        return reply.json()["id"]

    return _chapter


def titles(api, chapter_id):
    return [e["title"] for e in api.get(f"/api/chapters/{chapter_id}").json()["entries"]]


def test_one_run_counts_in_two_chapters(api, add, chapter):
    norway = chapter("Norway", "2026-10-12", "2026-10-26")
    training = chapter(
        "Half marathon", "2026-08-01", "2026-12-06", "habit", rule_category="exercise", rule_word="run"
    )
    add("Royal Palace", day="2026-10-13", category="exercise", activity="run", distance_km=10)
    add("Waffles", day="2026-10-12", category="food")
    add("Gym", day="2026-10-20", category="exercise", activity="gym")
    assert titles(api, norway) == ["Waffles", "Royal Palace", "Gym"]
    assert titles(api, training) == ["Royal Palace"]
    detail = api.get(f"/api/chapters/{training}").json()
    assert detail["entries"][0]["distance_km"] == 10
    assert "weekly_km" not in detail and "run_km" not in detail["summary"]
    assert [c["title"] for c in detail["overlapping"]] == ["Norway"]


def test_a_project_without_a_rule_collects_nothing_by_itself(api, add, chapter):
    project = chapter("Learning Norwegian", "2026-06-01", "2026-12-01", "project")
    entry = add("Lesson")
    assert titles(api, project) == []
    url = f"/api/chapters/{project}/entries/{entry['id']}"
    assert api.put(url, json={"included": True}).status_code == 204
    assert titles(api, project) == ["Lesson"]
    api.put(url, json={"included": None})
    assert titles(api, project) == []


def test_outer_chapters_come_first(api, chapter):
    chapter(
        "Winter",
        "2026-11-08",
        "2026-11-20",
        stops=[{"title": "City", "start_day": "2026-11-08", "end_day": "2026-11-10"}],
    )
    assert [c["title"] for c in api.get("/api/day").json()["chapters"]] == ["Winter", "City"]


def test_choices_beat_dates(api, add, chapter):
    trip = chapter("Goa", "2026-03-10", "2026-03-15")
    inside, outside = add("Work call", day="2026-03-11"), add("Bought tickets", day="2026-01-02")
    api.put(f"/api/chapters/{trip}/entries/{inside['id']}", json={"included": False})
    api.put(f"/api/chapters/{trip}/entries/{outside['id']}", json={"included": True})
    assert titles(api, trip) == ["Bought tickets"]


def test_a_chapter_keeps_the_words_it_came_from(api, chapter):
    trip = chapter("Goa", "2026-10-12", "2026-10-26", said="went to Goa 12 to 26 Oct")
    body = {"title": "Goa again", "type": "trip", "start_day": "2026-10-12", "end_day": "2026-10-26"}
    assert api.put(f"/api/chapters/{trip}", json=body).status_code == 200
    (saved,) = api.get("/api/export.json").json()["chapters"]
    assert (saved["title"], saved["said"]) == ("Goa again", "went to Goa 12 to 26 Oct")


def test_nesting_rules(api, chapter):
    norway = chapter(
        "Norway",
        "2026-10-12",
        "2026-10-26",
        stops=[{"title": "Oslo", "start_day": "2026-10-12", "end_day": "2026-10-16"}],
    )
    child = api.get(f"/api/chapters/{norway}").json()["children"][0]
    assert child["title"] == "Oslo"
    late = {
        "title": "Osaka",
        "type": "trip",
        "start_day": "2026-10-23",
        "end_day": "2026-10-30",
        "parent_id": norway,
    }
    assert api.post("/api/chapters", json=late).status_code == 422
    cycle = {
        "title": "Norway",
        "type": "trip",
        "start_day": "2026-10-12",
        "end_day": "2026-10-16",
        "parent_id": child["id"],
    }
    assert api.put(f"/api/chapters/{norway}", json=cycle).status_code == 422
    shorter = {"title": "Norway", "type": "trip", "start_day": "2026-10-14", "end_day": "2026-10-26"}
    assert api.put(f"/api/chapters/{norway}", json=shorter).status_code == 422
    assert api.get(f"/api/chapters/{norway}").json()["chapter"]["start_day"] == "2026-10-12"


def test_deleting_a_chapter_keeps_what_was_in_it(api, add, chapter):
    trip = chapter(
        "Goa",
        "2026-11-01",
        "2026-11-15",
        stops=[{"title": "Panaji", "start_day": "2026-11-02", "end_day": "2026-11-03"}],
    )
    entry = add("Beach")
    api.put(f"/api/chapters/{trip}/entries/{entry['id']}", json={"included": True})
    assert api.delete(f"/api/chapters/{trip}").status_code == 204
    assert [c["chapter"]["title"] for c in api.get("/api/chapters").json()["chapters"]] == ["Panaji"]
    assert len(api.get("/api/day").json()["entries"]) == 1


def test_a_future_chapter_opens(api, chapter):
    wedding = chapter("Wedding", "2026-12-18", "2026-12-22", "home")
    assert api.get(f"/api/chapters/{wedding}").status_code == 200
    open_ended = chapter("Piano", "2026-12-20", None, "habit")
    assert api.get(f"/api/chapters/{open_ended}").status_code == 200
