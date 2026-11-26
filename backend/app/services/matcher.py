"""Roster-scoped face embedding cache and 1-to-1 matcher."""

from collections import defaultdict
import math
import threading
from typing import Any, Callable, Collection, Dict, List, Optional, Set, Tuple

import numpy as np
from sqlalchemy.orm import Session

try:
    from ..config import settings
    from ..db import SessionLocal, engine as _app_engine
    from ..models import FaceEmbedding, Student
    from .face_engine import bytes_to_embedding
except (ImportError, ValueError):
    try:
        from backend.app.config import settings
        from backend.app.db import SessionLocal, engine as _app_engine
        from backend.app.models import FaceEmbedding, Student
        from backend.app.services.face_engine import bytes_to_embedding
    except ModuleNotFoundError:
        from app.config import settings
        from app.db import SessionLocal, engine as _app_engine
        from app.models import FaceEmbedding, Student
        from app.services.face_engine import bytes_to_embedding


_EMBEDDING_SIZE = 512
_VECTOR_EPSILON = 1e-10


class VectorCache:
    """Thread-safe process cache of normalized enrolled face vectors."""

    def __init__(self, session_factory: Optional[Callable[[], Session]] = None) -> None:
        self._lock = threading.RLock()
        self._items: List[Dict[str, Any]] = []
        self._dirty = True
        self._session_factory = session_factory
        # Used only when session_factory is None (isolated unit tests).
        self._test_db: Optional[Session] = None

    def count(self) -> int:
        with self._lock:
            return len(self._items)

    def _load_locked(self, db: Session) -> None:
        rows = (
            db.query(FaceEmbedding, Student)
            .join(Student, FaceEmbedding.student_id == Student.id)
            .all()
        )
        items: List[Dict[str, Any]] = []
        for embedding, student in rows:
            try:
                vector = np.asarray(
                    bytes_to_embedding(embedding.vector), dtype=np.float32
                ).reshape(-1)
            except (TypeError, ValueError):
                continue

            if vector.size != _EMBEDDING_SIZE or not np.all(np.isfinite(vector)):
                continue
            norm = float(np.linalg.norm(vector))
            if not math.isfinite(norm) or norm <= _VECTOR_EPSILON:
                continue

            vector = np.ascontiguousarray(vector / norm, dtype=np.float32)
            items.append(
                {
                    "student_id": int(student.id),
                    "student_code": str(student.student_code),
                    "full_name": str(student.full_name),
                    "angle": str(embedding.angle),
                    "vector": vector,
                }
            )

        self._items = items
        self._dirty = False

    def _resolve_and_load_locked(self, db: Optional[Session]) -> None:
        if db is not None and (
            self._session_factory is None or db.get_bind() is not _app_engine
        ):
            self._test_db = db
            self._load_locked(db)
            return
        if self._session_factory is not None:
            with self._session_factory() as fresh_db:
                self._load_locked(fresh_db)
            return
        if self._test_db is not None:
            self._load_locked(self._test_db)

    def load_from_db(self, db: Optional[Session] = None) -> None:
        """Load all student embeddings and normalize them as float32 vectors."""
        with self._lock:
            self._resolve_and_load_locked(db)

    def invalidate(self) -> None:
        """Mark cached vectors stale; the next read reloads atomically."""
        with self._lock:
            self._dirty = True

    def _ensure_loaded(self, db: Optional[Session] = None) -> None:
        with self._lock:
            if not self._dirty:
                return
            self._resolve_and_load_locked(db)

    def get_roster_vectors(
        self, roster_student_ids: Collection[int], db: Optional[Session] = None
    ) -> Tuple[List[Dict[str, Any]], np.ndarray]:
        """Return only roster embeddings and their row-stacked matrix."""
        self._ensure_loaded(db)
        roster_ids = set(roster_student_ids)
        with self._lock:
            roster_items = [
                dict(item) for item in self._items if item["student_id"] in roster_ids
            ]

        if not roster_items:
            return [], np.empty((0, _EMBEDDING_SIZE), dtype=np.float32)
        matrix = np.ascontiguousarray(
            np.stack([item["vector"] for item in roster_items]).astype(
                np.float32, copy=False
            )
        )
        return roster_items, matrix


vector_cache = VectorCache(session_factory=SessionLocal)


def _match_photo_group(
    group_entries: List[Tuple[int, Dict[str, Any]]],
    roster_items: List[Dict[str, Any]],
    roster_matrix: np.ndarray,
    front_threshold: float,
    side_threshold: float,
) -> Tuple[List[Dict[str, Any]], int]:
    """Perform greedy 1-to-1 matching for faces originating from a single photo."""
    embeddings = np.stack(
        [np.asarray(face["embedding"], dtype=np.float32).reshape(-1) for _, face in group_entries]
    )
    if embeddings.ndim != 2 or embeddings.shape[1] != _EMBEDDING_SIZE:
        raise ValueError("Each query embedding must contain exactly 512 values")
    if not np.all(np.isfinite(embeddings)):
        raise ValueError("Query embedding contains non-finite values")
    norms = np.linalg.norm(embeddings, axis=1, keepdims=True)
    if np.any(~np.isfinite(norms)) or np.any(norms <= _VECTOR_EPSILON):
        raise ValueError("Query embedding norm is zero or invalid")
    embeddings = embeddings / norms

    similarities = np.dot(embeddings, roster_matrix.T)
    candidates = [
        (float(similarities[local_idx, roster_idx]), local_idx, roster_idx)
        for local_idx in range(similarities.shape[0])
        for roster_idx in range(similarities.shape[1])
    ]
    candidates.sort(key=lambda c: c[0] if math.isfinite(c[0]) else -1.0, reverse=True)

    matched_local: Set[int] = set()
    matched_students: Set[int] = set()
    matches: List[Dict[str, Any]] = []

    for score, local_idx, roster_idx in candidates:
        if not math.isfinite(score):
            continue
        if local_idx in matched_local:
            continue

        roster_item = roster_items[roster_idx]
        student_id = roster_item["student_id"]
        if student_id in matched_students:
            continue

        orig_idx, face_meta = group_entries[local_idx]
        query_angle = face_meta.get("angle", "front")
        roster_angle = roster_item["angle"]
        # Only relax to side_threshold when the *query* itself is a side pose matching front or same side.
        is_side = query_angle in ("left", "right") and roster_angle in ("front", query_angle)
        threshold = side_threshold if is_side else front_threshold
        if score < threshold:
            continue

        matched_local.add(local_idx)
        matched_students.add(student_id)
        matches.append(
            {
                "student_id": student_id,
                "student_code": roster_item["student_code"],
                "full_name": roster_item["full_name"],
                "confidence": round(score, 4),
                "query_index": orig_idx,
                "matched_angle": roster_angle,
                "query_angle": query_angle,
                "status": "present",
            }
        )

    return matches, len(group_entries) - len(matched_local)


def match_faces_against_roster(
    query_faces: List[Dict[str, Any]],
    roster_student_ids: Collection[int],
    db: Session,
    front_threshold: Optional[float] = None,
    side_threshold: Optional[float] = None,
) -> Dict[str, Any]:
    """Match query faces per photo to distinct students in the active course roster."""
    if not query_faces:
        return {"recognized": [], "unknown_count": 0, "matched_student_ids": []}

    if not roster_student_ids:
        return {
            "recognized": [],
            "unknown_count": len(query_faces),
            "matched_student_ids": [],
        }

    active_front = settings.MATCH_THRESHOLD if front_threshold is None else front_threshold
    active_side = settings.SIDE_MATCH_THRESHOLD if side_threshold is None else side_threshold

    roster_items, roster_matrix = vector_cache.get_roster_vectors(roster_student_ids, db=db)
    if not roster_items:
        return {
            "recognized": [],
            "unknown_count": len(query_faces),
            "matched_student_ids": [],
        }

    # Group by photo_index so same-photo faces remain 1-to-1 while multi-photo sightings merge cleanly.
    photo_groups: Dict[int, List[Tuple[int, Dict[str, Any]]]] = defaultdict(list)
    for idx, face in enumerate(query_faces):
        group_key = int(face.get("photo_index", 0))
        photo_groups[group_key].append((idx, face))

    best_by_student: Dict[int, Dict[str, Any]] = {}
    total_unknown = 0
    for group_key in sorted(photo_groups.keys()):
        group_matches, group_unknown = _match_photo_group(
            photo_groups[group_key], roster_items, roster_matrix, active_front, active_side
        )
        total_unknown += group_unknown
        for match in group_matches:
            sid = match["student_id"]
            if sid not in best_by_student or match["confidence"] > best_by_student[sid]["confidence"]:
                best_by_student[sid] = match

    recognized = sorted(best_by_student.values(), key=lambda m: m["confidence"], reverse=True)
    return {
        "recognized": recognized,
        "unknown_count": total_unknown,
        "matched_student_ids": [item["student_id"] for item in recognized],
    }
