"""Pure 2D virtual boundary crossing + 300s debounce helper for campus RTSP workers."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True)
class Point:
    x: float
    y: float


@dataclass(frozen=True)
class LineBoundary:
    p1: Point
    p2: Point
    entry_vector: Point = Point(0.0, 1.0)


def signed_line_distance(boundary: LineBoundary, p: Point) -> float:
    return (boundary.p2.x - boundary.p1.x) * (p.y - boundary.p1.y) - (
        boundary.p2.y - boundary.p1.y
    ) * (p.x - boundary.p1.x)


def detect_crossing(
    boundary: LineBoundary, prev_pos: Point, curr_pos: Point
) -> Literal["entry", "exit"] | None:
    d_prev = signed_line_distance(boundary, prev_pos)
    d_curr = signed_line_distance(boundary, curr_pos)
    if abs(d_prev) < 1e-6:
        return None
    eff_curr = (-1e-5 if d_prev > 0 else 1e-5) if abs(d_curr) < 1e-6 else d_curr
    if (d_prev > 0) == (eff_curr > 0):
        return None

    dx = curr_pos.x - prev_pos.x
    dy = curr_pos.y - prev_pos.y
    lx = boundary.p2.x - boundary.p1.x
    ly = boundary.p2.y - boundary.p1.y
    denom = dx * ly - dy * lx
    if abs(denom) > 1e-9:
        u = ((boundary.p1.y - prev_pos.y) * dx - (boundary.p1.x - prev_pos.x) * dy) / -denom
        if u < -0.1 or u > 1.1:
            return None

    nx, ny = -ly, lx
    if nx * boundary.entry_vector.x + ny * boundary.entry_vector.y < 0:
        nx, ny = -nx, -ny
    dot = dx * nx + dy * ny
    if abs(dot) < 1e-9:
        return None
    return "entry" if dot > 0 else "exit"
