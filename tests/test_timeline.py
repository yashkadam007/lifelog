from lifelog.timeline import Span, covered, gaps, split_by_key


def test_overlap_counts_once():
    assert covered([Span(60, 120), Span(90, 150), Span(200, 210)]) == 100


def test_shared_time_is_split():
    assert split_by_key([Span(0, 60, "run"), Span(0, 30, "book")]) == {"run": 45, "book": 15}


def test_gaps_ignore_short_ones_and_the_edges():
    assert gaps([Span(60, 120), Span(130, 200), Span(300, 400)], start=60, end=400) == [Span(200, 300)]
    assert gaps([], start=0, end=100) == [Span(0, 100)]
    assert gaps([Span(0, 500)], start=100, end=200) == []
