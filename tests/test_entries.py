def test_day_adds_up(api, add):
    add("Morning run", start_min=390, end_min=465, category="exercise", activity="run", distance_km=12.4)
    add("Audiobook", start_min=390, end_min=450)
    add("Read", duration_min=60)
    add("Dinner", start_min=1200, end_min=1350, status="planned", people=["Alex"])
    day = api.get("/api/day").json()
    assert [e["title"] for e in day["entries"]] == ["Read", "Morning run", "Audiobook", "Dinner"]
    summary = day["summary"]
    assert "run_km" not in summary
    assert (
        summary["entries"],
        summary["logged_minutes"],
        day["entries"][1]["distance_km"],
        summary["people"],
    ) == (
        3,
        135,
        12.4,
        [],
    )
    assert day["waking_minutes"] == 600 and day["logged_waking_minutes"] == 45


def test_gap_and_midnight(api, add):
    add("Late show", day="2026-11-08", start_min=1380, end_min=1480)
    add("Breakfast", start_min=480, end_min=540)
    add("Temple", start_min=660, end_min=720)
    day = api.get("/api/day?day=2026-11-09").json()
    assert [e["title"] for e in day["carried"]] == ["Late show"]
    assert {"start": 540, "end": 660} in day["gaps"]
    assert all(g["end"] <= 17 * 60 for g in day["gaps"])


def test_a_plan_is_not_a_gap(api, add):
    add("Lunch", start_min=480, end_min=540)
    add("Film", start_min=600, end_min=720, status="planned")
    add("Dinner", start_min=780, end_min=840)
    assert api.get("/api/day").json()["gaps"] == [{"start": 540, "end": 600}, {"start": 720, "end": 780}]


def test_an_end_before_the_start_means_the_next_day(add):
    assert add("Late show", day="2026-11-08", start_min=1380, end_min=40)["end_min"] == 1480


def test_time_is_stored_one_way(api, add):
    entry = add("Gym", start_min=360, duration_min=90)
    assert (entry["end_min"], entry["minutes"]) == (450, 90)
    url = f"/api/entries/{entry['id']}"
    changed = api.patch(
        url, json={"start_min": None, "end_min": None, "duration_min": 60, "part_of_day": "evening"}
    ).json()
    assert (changed["start_min"], changed["minutes"], changed["part_of_day"]) == (None, 60, "evening")
    assert api.patch(url, json={"start_min": None, "end_min": 500}).status_code == 422


def test_future_needs_planned(api):
    body = {"title": "Wedding", "day": "2026-12-18"}
    assert api.post("/api/entries", json=[body]).status_code == 422
    assert api.post("/api/entries", json=[{**body, "status": "planned"}]).status_code == 201


def test_saving_several_is_all_or_nothing(api):
    items = [{"title": "Fine", "day": "2026-11-09"}, {"title": "Not yet", "day": "2026-12-25"}]
    assert api.post("/api/entries", json=items).status_code == 422
    assert api.get("/api/day").json()["entries"] == []


def test_people_and_places_are_reused(api, add):
    first = add(
        "Dinner",
        day="2025-10-21",
        place="Old Mill, Riverton, Northshire",
        people=["Alex"],
        foods=["Veg soup"],
    )
    second = add("Dinner", place="old mill", people=["alex", "Alex"], start_min=600, end_min=700)
    assert second["place"] == first["place"] and second["place"]["path"] == [
        "Old Mill",
        "Riverton",
        "Northshire",
    ]
    assert second["people"] == ["Alex"]
    detail = api.get(f"/api/entries/{second['id']}").json()
    assert (detail["visit_count"], detail["first_visit"]) == (2, "2025-10-21")


def test_delete_undo(api, add):
    entry = add("Oops")
    assert api.delete(f"/api/entries/{entry['id']}").status_code == 204
    assert api.get(f"/api/entries/{entry['id']}").status_code == 404
    assert [e["title"] for e in api.get("/api/entries/deleted").json()] == ["Oops"]
    api.post(f"/api/entries/{entry['id']}/restore")
    assert len(api.get("/api/day").json()["entries"]) == 1


def test_neighbours(api, add):
    ids = [
        add(t, start_min=s, end_min=e)["id"]
        for t, s, e in [("A", 60, 120), ("B", 130, 200), ("C", 180, 220), ("D", 300, 320)]
    ]
    detail = api.get(f"/api/entries/{ids[1]}").json()
    assert detail["before"]["title"] == "A" and detail["after"]["title"] == "D"
    assert [e["title"] for e in detail["overlaps"]] == ["C"]


def test_on_this_day(api, add):
    add("Expo", day="2025-11-09")
    assert [e["title"] for e in api.get("/api/day").json()["on_this_day"]] == ["Expo"]


def test_shortcuts_need_repeats(api, add):
    add("Gym", day="2026-11-01")
    add("gym", day="2026-11-05")
    add("Once")
    assert [e["title"] for e in api.get("/api/shortcuts").json()] == ["gym"]


def test_only_its_own_pages_may_call(api):
    body = [{"title": "x", "day": "2026-11-09"}]
    assert api.get("/api/day", headers={"Host": "evil.test"}).status_code == 403
    assert api.post("/api/entries", json=body, headers={"Origin": "http://evil.test"}).status_code == 403
    assert api.post("/api/entries", json=body, headers={"X-Lifelog": ""}).status_code == 403
    assert api.post("/api/entries", json=body, headers={"Origin": "https://log.test:8092"}).status_code == 201


def test_export(api, add):
    add("=SUM(A1)", people=["Ann", "Ben"], note="hello", fields={"Rating": "5 / 5"})
    data = api.get("/api/export.json").json()
    assert data["entries"][0]["people"] == ["Ann", "Ben"]
    text = api.get("/api/export.csv").text
    assert "'=SUM(A1)" in text and "Ann; Ben" in text and "Rating: 5 / 5" in text


def test_quick_add_knows_the_log(api, add):
    add("Dinner", day="2025-10-21", place="Old Mill, Riverton", people=["Alex"])
    api.post(
        "/api/chapters",
        json={"title": "Winter at home", "type": "home", "start_day": "2026-11-04", "end_day": "2026-11-12"},
    )
    reply = api.post("/api/drafts", json={"text": "dinner at old mill with alex 1 to 2 pm"}).json()
    entry = reply["draft"]["entries"][0]
    assert (entry["place"], entry["people"]) == ("Old Mill, Riverton", ["Alex"])
    assert "place" in entry["guessed"]
    assert (reply["visits"], reply["inside"]) == ([1], [["Winter at home"]])
    assert api.get("/api/day").json()["entries"] == []
    assert api.post("/api/drafts", json={"text": "x", "engine": "claude"}).status_code == 503
