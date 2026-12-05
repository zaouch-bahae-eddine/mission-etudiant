import re
from app.models.ocr_block import OCRBlock

class MRZExtractor:

    FORMATS = {
        "TD1": (3, 30),
        "TD2": (2, 36),
        "TD3": (2, 44),
    }

    @staticmethod
    def normalize(text: str) -> str:
        return re.sub(r"\s+", "", text).upper()

    def is_mrz_line(self, text: str) -> bool:
        text = self.normalize(text)

        return (
            len(text) in (30, 36, 44)
            and bool(re.fullmatch(r"[A-Z0-9<]+", text))
        )

    def extract(self, blocks: list[OCRBlock]) -> list[str] | None:

        candidates = [
            block for block in blocks
            if self.is_mrz_line(block.text)
        ]

        candidates.sort(key=lambda block: block.y_min)

        lines = [
            self.normalize(block.text)
            for block in candidates
        ]

        for _, (line_count, line_length) in self.FORMATS.items():
            if (
                len(lines) == line_count
                and all(
                    len(line) == line_length
                    for line in lines
                )
            ):
                return lines

        return None