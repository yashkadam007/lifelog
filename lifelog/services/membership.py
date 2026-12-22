"""Which entries belong to which chapters. Always worked out, never stored, so it cannot go stale."""

import re

from lifelog.db.models import Chapter, Entry
from lifelog.vocabulary import COLLECTS_EVERYTHING, Status


def includes(chapter: Chapter, entry: Entry) -> bool:
    """A manual choice wins. Otherwise the day must fit, and a habit or project must match its rule."""
    for choice in chapter.choices:
        if choice.entry_id == entry.id:
            return choice.included
    if entry.status == Status.SKIPPED or entry.day < chapter.start_day:
        return False
    if chapter.end_day and entry.day > chapter.end_day:
        return False
    if not chapter.rule_category and not chapter.rule_word:
        return chapter.type in COLLECTS_EVERYTHING
    if chapter.rule_category and entry.category != chapter.rule_category:
        return False
    if not chapter.rule_word:
        return True
    word = chapter.rule_word.lower()
    return entry.activity == word or bool(re.search(rf"\b{re.escape(word)}", entry.title.lower()))
