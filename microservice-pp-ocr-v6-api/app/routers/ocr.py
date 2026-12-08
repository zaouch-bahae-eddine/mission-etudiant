
from contextlib import contextmanager

from fastapi import APIRouter, UploadFile, File, Request, HTTPException
from tempfile import TemporaryDirectory
from pathlib import Path

from app.schemas.school_enrollment_certificate import SchoolEnrollmentCertificate

router = APIRouter(
    prefix="/ocr",
    tags=["OCR"]
)

MAX_FILE_SIZE = 5 * 1024 * 1024

ALLOWED_FORMATS = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "application/pdf": ".pdf"
}


@contextmanager
def temporary_document(file: UploadFile):
    extension = ALLOWED_FORMATS.get(file.content_type)

    if extension is None:
        raise HTTPException(
            status_code=415,
            detail="Unsupported file format"
        )

    content = file.file.read(MAX_FILE_SIZE + 1)

    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=413,
            detail="File too large"
        )

    if not content:
        raise HTTPException(
            status_code=400,
            detail="Empty file"
        )

    with TemporaryDirectory() as temp_dir:
        file_path = Path(temp_dir) / f"document{extension}"

        file_path.write_bytes(content)
        yield str(file_path)


@router.post("")
def extract_text(
    request: Request,
    file: UploadFile = File(...)
):
    with temporary_document(file) as file_path:
        return request.app.state.ocr_service.extract(file_path)


@router.post("/identity-card")
def extract_identity_card_text(
    request: Request,
    file: UploadFile = File(...)
):
    with temporary_document(file) as file_path:
        return request.app.state.document_service.extract_identity(file_path)


@router.post("/school-enrollment-certificate")
def extract_school_enrollment_certificate(
    request: Request,
    file: UploadFile = File(...)
) -> SchoolEnrollmentCertificate:
    with temporary_document(file) as file_path:
        return request.app.state.document_service.extract_school_enrollment_certificate(
            file_path
        )
