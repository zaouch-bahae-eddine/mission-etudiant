from fastapi import FastAPI
from contextlib import asynccontextmanager

from app.routers.ocr import router as ocr_router
from app.services.ocr_service import OCRService
from app.services.llm_service import LLMService
from app.services.document_service import DocumentService


@asynccontextmanager
async def lifespan(app: FastAPI):
    print("Loading OCR model...")

    app.state.ocr_service = OCRService()
    app.state.llm_service = LLMService()
    app.state.document_service = DocumentService(
        ocr_service=app.state.ocr_service,
        llm_service=app.state.llm_service
    )

    print("OCR model ready")

    try:
        yield
    finally:
        del app.state.document_service
        del app.state.llm_service
        del app.state.ocr_service


app = FastAPI(
    title="OCR API",
    version="1.0.0",
    lifespan=lifespan
)

app.include_router(ocr_router)


@app.get("/health")
def health():
    return {"status": "ok"}
