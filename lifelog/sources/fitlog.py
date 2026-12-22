"""Reads finished workouts from Fitlog. One way: nothing is ever written back."""

import http.client
import json
import re
import socket
from datetime import date
from pathlib import Path

from pydantic import BaseModel, ValidationError

from lifelog.errors import Unavailable


class Workout(BaseModel):
    id: str
    replaces: str | None  # the device recording this manual workout was merged with
    day: date
    title: str
    activity: str
    start_min: int | None
    minutes: int | None
    distance_km: float | None
    note: str
    fields: dict


class _UnixConnection(http.client.HTTPConnection):
    def __init__(self, path: Path, host: str):
        super().__init__(host, timeout=20)
        self._path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(str(self._path))


class FitlogSource:
    def __init__(self, path: Path, *, host: str):
        self._path, self._host = path, host

    def workouts(self) -> list[Workout]:
        connection = _UnixConnection(self._path, self._host)
        try:
            connection.request("GET", "/api/state", headers={"Host": self._host})
            response = connection.getresponse()
            if response.status != 200:
                raise Unavailable(f"Fitlog answered {response.status}.")
            return [read_workout(item) for item in json.loads(response.read())["entries"]]
        except (OSError, http.client.HTTPException) as error:
            raise Unavailable("Fitlog can't be reached.") from error
        except (ValueError, KeyError, TypeError, ValidationError) as error:
            raise Unavailable("Fitlog sent something unexpected.") from error
        finally:
            connection.close()


def read_workout(item: dict) -> Workout:
    clock = re.fullmatch(r"(\d{2}):(\d{2})", item.get("time") or "")
    minutes = round(item.get("minutes") or 0)
    fields = {"Average heart rate": f"{item['hr']} bpm"} if item.get("hr") else {}
    if item.get("sets"):
        fields["Exercises"] = str(
            len({s.get("exercise") or s.get("name") for s in item["sets"] if isinstance(s, dict)})
        )
        fields["Sets"] = str(len(item["sets"]))
    return Workout(
        id=item["id"],
        replaces=item.get("device"),
        day=item["date"],
        title=item["title"],
        activity=item["kind"],
        start_min=int(clock[1]) * 60 + int(clock[2]) if clock else None,
        minutes=minutes if 0 < minutes <= 1440 else None,
        distance_km=item.get("km") or None,
        note=item.get("note") or "",
        fields=fields,
    )
