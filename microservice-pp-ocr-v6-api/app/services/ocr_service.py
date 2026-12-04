
from app.ocr import create_ocr_model
from threading import Lock
from time import perf_counter
from app.models.ocr_block import OCRBlock
from app.utils.ocr_layout import OCRLayout
from app.extractors.residence_permit_extractor import ResidencePermitExtractor
class OCRService:

    def __init__(self):
        self.model = create_ocr_model()
        self.lock = Lock()

    def extract(self, file_path: str):
        start = perf_counter()
        pages = []

        with self.lock:
            results = self.model.predict_iter(file_path)

            for result in results:
                page_index = result["page_index"]

                lines = [
                    {
                        "text": text,
                        "confidence": float(score)
                    }
                    for text, score in zip(
                        result["rec_texts"],
                        result["rec_scores"]
                    )
                ]

                pages.append({
                    "page": (
                        page_index + 1
                        if page_index is not None
                        else 1
                    ),
                    "text": "\n".join(
                        line["text"] for line in lines
                    ),
                    "lines": lines
                })

        return {
            "text": "\n\n".join(
                page["text"] for page in pages
            ),
            "page_count": len(pages),
            "pages": pages,
            "processing_time_ms": round(
                (perf_counter() - start) * 1000
            )
        }

    def extract_identity_card(self, file_path: str):
        data_brute = self.extract(file_path)

        with self.lock:
            results = self.model.predict_iter(file_path)
        
            for result in results:
                page_index = result["page_index"]
                blocks = [
                    OCRBlock(
                        text=text,
                        confidence=float(score),
                        box=box.tolist()
                    )
                    for text, score, box in zip(
                        result["rec_texts"],
                        result["rec_scores"],
                        result["rec_boxes"]
                    )
                ]
            extractor = ResidencePermitExtractor()
            identity_card_data = extractor.extract(blocks)
        
        return identity_card_data
