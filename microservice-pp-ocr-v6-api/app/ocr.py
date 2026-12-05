import os
from paddleocr import PaddleOCR


def create_ocr_model():
    model_size = os.getenv("OCR_MODEL_SIZE", "medium")

    if model_size not in ("tiny", "small", "medium"):
        raise ValueError("Invalid OCR model size")

    print(f"Loading OCR model: {model_size}")
    return PaddleOCR(
        text_detection_model_name=f"PP-OCRv6_{model_size}_det",
        text_recognition_model_name=f"PP-OCRv6_{model_size}_rec",
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        device="cpu",
        cpu_threads=2,
        return_word_box=True
    )