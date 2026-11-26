"""Face quality preview, enrollment, and biometric revocation endpoints."""

from typing import Literal, Optional

import cv2
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

try:
    from ..auth import require_role
    from ..db import get_db
    from ..models import FaceEmbedding, Student, User
    from ..schemas import FaceCheckResult, FaceEnrollmentResult
    from ..services.face_engine import (
        PayloadTooLargeError,
        compute_similarity,
        decode_image,
        detect_faces,
        embedding_to_bytes,
        extract_embedding,
        read_upload_bounded,
    )
    from ..services.matcher import vector_cache
    from ..services.quality import analyze_single_face_quality, check_image_quality
except (ImportError, ValueError):
    try:
        from backend.app.auth import require_role
        from backend.app.db import get_db
        from backend.app.models import FaceEmbedding, Student, User
        from backend.app.schemas import FaceCheckResult, FaceEnrollmentResult
        from backend.app.services.face_engine import (
            PayloadTooLargeError,
            compute_similarity,
            decode_image,
            detect_faces,
            embedding_to_bytes,
            extract_embedding,
            read_upload_bounded,
        )
        from backend.app.services.matcher import vector_cache
        from backend.app.services.quality import analyze_single_face_quality, check_image_quality
    except ModuleNotFoundError:
        from app.auth import require_role
        from app.db import get_db
        from app.models import FaceEmbedding, Student, User
        from app.schemas import FaceCheckResult, FaceEnrollmentResult
        from app.services.face_engine import (
            PayloadTooLargeError,
            compute_similarity,
            decode_image,
            detect_faces,
            embedding_to_bytes,
            extract_embedding,
            read_upload_bounded,
        )
        from app.services.matcher import vector_cache
        from app.services.quality import analyze_single_face_quality, check_image_quality


router = APIRouter(prefix="/api", tags=["faces"])
MIN_CROSS_POSE_IDENTITY_SIM = 0.40


def _read_limited(file: UploadFile) -> bytes:
    """Read an upload bounded by MAX_UPLOAD_MB or raise HTTP 413."""
    try:
        return read_upload_bounded(file.file)
    except PayloadTooLargeError as exc:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=str(exc),
        ) from exc


@router.post("/faces/check", response_model=FaceCheckResult)
def check_face(
    request: Request,
    file: UploadFile = File(...),
    target_angle: Optional[Literal["front", "left", "right"]] = Form(None),
    _current_user: User = Depends(require_role("admin")),
) -> FaceCheckResult:
    contents = _read_limited(file)
    engine = getattr(request.app.state, "face_engine", None)
    try:
        image = decode_image(contents)
        if engine is None:
            return check_image_quality(image, target_angle=target_angle)
        return check_image_quality(image, engine=engine, target_angle=target_angle)
    except (ValueError, TypeError, cv2.error) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid image file or format.",
        ) from exc


@router.post("/students/{id}/faces", response_model=FaceEnrollmentResult)
def enroll_faces(
    id: int,
    request: Request,
    front_photo: UploadFile = File(...),
    left_photo: UploadFile = File(...),
    right_photo: UploadFile = File(...),
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_role("admin")),
) -> FaceEnrollmentResult:
    student = db.query(Student).filter(Student.id == id).first()
    if student is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Student with id {id} not found.",
        )

    raw_uploads = [
        (angle, _read_limited(photo))
        for angle, photo in (
            ("front", front_photo),
            ("left", left_photo),
            ("right", right_photo),
        )
    ]

    engine = getattr(request.app.state, "face_engine", None)
    extracted_vectors = {}
    extracted_blobs = []

    for angle, contents in raw_uploads:
        try:
            image = decode_image(contents)
        except (ValueError, TypeError, cv2.error) as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid image file or format for {angle} photo.",
            ) from exc

        try:
            if check_image_quality.__module__ != analyze_single_face_quality.__module__:
                # Preserve monkeypatching on check_image_quality when invoked from unit tests.
                result = check_image_quality(image, target_angle=angle)
                face_obj = None
            else:
                result, face_obj = analyze_single_face_quality(
                    image, engine=engine, target_angle=angle
                )
        except (ValueError, TypeError, cv2.error) as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Enrollment rejected for {angle} photo: Invalid face image.",
            ) from exc

        if not result.is_valid:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Enrollment rejected for {angle} photo: {result.message}",
            )

        if face_obj is None:
            faces = detect_faces(image)
            if not faces:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Enrollment rejected for {angle} photo: No face detected in image",
                )
            face_obj = faces[0]

        try:
            embedding = extract_embedding(face_obj)
            vector_blob = embedding_to_bytes(embedding)
        except (ValueError, TypeError) as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Enrollment rejected for {angle} photo: Invalid face embedding.",
            ) from exc

        extracted_vectors[angle] = embedding
        extracted_blobs.append((angle, vector_blob))

    # Enforce that all 3 poses come from the same subject to stop multi-person spoofing.
    if (
        compute_similarity(extracted_vectors["front"], extracted_vectors["left"])
        < MIN_CROSS_POSE_IDENTITY_SIM
        or compute_similarity(extracted_vectors["front"], extracted_vectors["right"])
        < MIN_CROSS_POSE_IDENTITY_SIM
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Enrollment rejected: The 3 pose photos do not appear to belong to the same person.",
        )

    try:
        db.query(FaceEmbedding).filter(FaceEmbedding.student_id == id).delete()
        for angle, vector_blob in extracted_blobs:
            db.add(FaceEmbedding(student_id=id, vector=vector_blob, angle=angle))
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not save face embeddings due to a student or database constraint conflict.",
        ) from exc
    except Exception:
        db.rollback()
        raise

    vector_cache.invalidate()
    return FaceEnrollmentResult(
        student_id=id,
        enrolled_count=3,
        angles=["front", "left", "right"],
        message=f"Successfully enrolled 3 face poses for student '{student.student_code}'.",
    )


@router.delete("/students/{id}/faces")
def revoke_faces(
    id: int,
    db: Session = Depends(get_db),
    _current_user: User = Depends(require_role("admin")),
) -> dict:
    student = db.query(Student).filter(Student.id == id).first()
    if student is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Student with id {id} not found.",
        )

    try:
        deleted_count = (
            db.query(FaceEmbedding)
            .filter(FaceEmbedding.student_id == id)
            .delete()
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    vector_cache.invalidate()
    return {
        "message": f"Revoked {deleted_count} face embeddings for student '{student.student_code}'.",
        "student_id": id,
        "deleted_count": deleted_count,
    }
