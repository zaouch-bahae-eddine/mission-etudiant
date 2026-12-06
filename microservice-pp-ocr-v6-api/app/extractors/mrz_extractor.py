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

        ordered_lines = [
            self.normalize(block.text)
            for block in sorted(blocks, key=lambda block: block.y_min)
        ]
        for format_name, (line_count, line_length) in self.FORMATS.items():
            candidates = [
                line for line in ordered_lines
                if len(line) <= line_length
                and (len(line) >= 15 or "<<" in line)
                and re.fullmatch(r"[A-Z0-9<]+", line)
            ]
            for start in range(len(candidates) - line_count + 1):
                group = candidates[start:start + line_count]
                completed = self._complete_group(group, format_name, line_length)
                if completed is not None:
                    return completed

        return None

    @staticmethod
    def _complete_group(lines: list[str], format_name: str, width: int) -> list[str] | None:
        first, second = lines[:2]
        if not re.match(r"[A-Z][A-Z<][A-Z]{3}", first):
            return None

        if format_name == "TD1":
            names = lines[2]
            if len(first) < 15:
                return None
            if not re.fullmatch(r"[A-Z]+(?:<[A-Z]+)*<<[A-Z]+(?:<[A-Z]+)*<*", names):
                return None
            if not re.match(r"\d{7}[MF<]\d{7}[A-Z]{3}", second):
                return None
        elif "<<" not in first[5:] or not re.match(
            r"[A-Z0-9<]{9}\d[A-Z]{3}\d{7}[MF<]\d{7}", second
        ):
            return None

        if len(first) < width and not first.endswith("<"):
            return None
        first = first.ljust(width, "<")

        if len(second) < width:
            if not re.search(r"<\d$", second):
                return None
            second = second[:-1].ljust(width - 1, "<") + second[-1]

        if format_name == "TD1":
            return [first, second, names.ljust(width, "<")]
        return [first, second]
