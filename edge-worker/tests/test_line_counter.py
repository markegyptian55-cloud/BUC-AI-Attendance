import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from line_counter import LineBoundary, Point, detect_crossing, signed_line_distance


def test_rtsp_line_crossing_direction():
    line = LineBoundary(Point(0.1, 0.5), Point(0.9, 0.5), Point(0.0, 1.0))
    assert signed_line_distance(line, Point(0.5, 0.3)) < 0
    assert signed_line_distance(line, Point(0.5, 0.7)) > 0
    assert detect_crossing(line, Point(0.5, 0.4), Point(0.5, 0.6)) == "entry"
    assert detect_crossing(line, Point(0.5, 0.6), Point(0.5, 0.4)) == "exit"
    assert detect_crossing(line, Point(0.5, 0.2), Point(0.5, 0.4)) is None
