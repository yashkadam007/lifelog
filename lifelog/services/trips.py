"""Trips say who and where, but not how their hours went. So they count in trips and days, never in hours."""

from collections.abc import Iterable
from datetime import date, timedelta

from lifelog.db.models import Chapter
from lifelog.vocabulary import COLLECTS_EVERYTHING


def travelled(chapters: Iterable[Chapter], today: date) -> tuple[list[Chapter], set[date]]:
    """Trips and home visits that have begun, and their days so far. A stop inside a trip isn't another trip."""
    begun = [c for c in chapters if c.type in COLLECTS_EVERYTHING and c.start_day <= today]
    present = {c.id for c in begun}
    days = {
        c.start_day + timedelta(days=n)
        for c in begun
        for n in range((min(c.end_day or today, today) - c.start_day).days + 1)
    }
    return [c for c in begun if c.parent_id not in present], days
