"""Reads finished workouts from Fitlog. One way: nothing is ever written back."""

import http.client
import json
import re
import socket
from datetime import date
from pathlib import Path

from pydantic import BaseModel, Field, FiniteFloat, ValidationError

from lifelog.errors import Unavailable


class Workout(BaseModel):
    id: str = Field(min_length=1)
    replaces: str | None  # the device recording this manual workout was merged with
    day: date
    title: str
    activity: str
    start_min: int | None
    minutes: int | None


class Measurements(BaseModel):
    km: FiniteFloat | None
    hr: FiniteFloat | None
    sets: int = Field(ge=0)
    exercises: int = Field(ge=0)

    def display(self) -> dict[str, str]:
        fields = {"Average heart rate": f"{self.hr:g} bpm"} if self.hr else {}
        if self.sets:
            fields.update(Exercises=str(self.exercises), Sets=str(self.sets))
        return fields


class Result(BaseModel):
    details: dict[str, Measurements]
    matches: list[str]
    total_km: FiniteFloat


class _UnixConnection(http.client.HTTPConnection):
    def __init__(self, path: Path, host: str):
        super().__init__(host, timeout=2)
        self._path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(str(self._path))


class FitlogSource:
    def __init__(self, path: Path, *, host: str):
        self._path, self._host = path, host

    def workouts(self) -> list[Workout]:
        try:
            items = self._request("/api/workouts")["entries"]
            return [read_workout(item) for item in items]
        except (ValueError, KeyError, TypeError, AttributeError) as error:
            raise Unavailable("Fitlog sent an invalid workout list.") from error

    def query(self, ids: list[str], bounds: dict[str, float]) -> Result:
        try:
            result = Result.model_validate(self._request("/api/workouts/query", {"ids": ids, **bounds}))
            if not set(result.matches) <= result.details.keys() <= set(ids):
                raise ValueError()
            return result
        except (ValidationError, ValueError) as error:
            raise Unavailable("Fitlog sent invalid measurements.") from error

    def _request(self, path: str, body: dict | None = None) -> dict:
        connection = _UnixConnection(self._path, self._host)
        try:
            connection.request(
                "POST" if body else "GET",
                path,
                json.dumps(body) if body else None,
                headers={"Host": self._host, "X-Workout-Read": "1", "Content-Type": "application/json"},
            )
            response = connection.getresponse()
            if response.status != 200:
                raise Unavailable(f"Fitlog answered {response.status}.")
            return json.loads(response.read())
        except (OSError, http.client.HTTPException) as error:
            raise Unavailable("Fitlog can't be reached.") from error
        except (ValueError, KeyError, TypeError, ValidationError) as error:
            raise Unavailable("Fitlog sent something unexpected.") from error
        finally:
            connection.close()


def read_workout(item: dict) -> Workout:
    clock = re.fullmatch(r"(\d{2}):(\d{2})", item.get("time") or "")
    minutes = round(item.get("minutes") or 0)
    return Workout(
        id=item["id"],
        replaces=item.get("device"),
        day=item["date"],
        title=item["title"],
        activity=item["kind"],
        start_min=int(clock[1]) * 60 + int(clock[2]) if clock else None,
        minutes=minutes if 0 < minutes <= 1440 else None,
    )
