from fastapi import FastAPI
from contextlib import asynccontextmanager

from app.routers.ocr import router as ocr_router
from app.services.ocr_service import OCRService


@asynccontextmanager
async def lifespan(app: FastAPI):
    print("Loading OCR model...")

    app.state.ocr_service = OCRService()

    print("OCR model ready")

    yield

    del app.state.ocr_service


app = FastAPI(
    title="PP-OCRv6 API",
    version="1.0.0",
    lifespan=lifespan
)

app.include_router(ocr_router)


@app.get("/health")
def health():
    return {"status": "ok"}
