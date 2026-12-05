from app.models.ocr_block import OCRBlock

class OCRLayout:

    def __init__(self, blocks: list[OCRBlock]):
        self.blocks = blocks

    def find_label(self, label: str) -> OCRBlock | None:
        return next(
            (
                block for block in self.blocks
                if label.upper().strip() in block.text.upper().strip()
            ),
            None,
        )

    def find_below(
        self,
        anchor: OCRBlock,
        x_tolerance: float = 1.0,
        max_distance: float = 5.0,
    ) -> list[OCRBlock]:
        if anchor is None:
            print('Anchor is None, returning empty list')
            return []
        
        candidates = [
            block for block in self.blocks
            if block.y_min >= anchor.y_max
            and abs(block.x_min - anchor.x_min)
                <= anchor.height * x_tolerance
            and block.y_min - anchor.y_max
                <= anchor.height * max_distance
        ]

        return sorted(
            candidates,
            key=lambda block: block.y_min,
        )

    def find_same_row(
        self,
        anchor: OCRBlock,
        tolerance: float = 0.5,
    ) -> list[OCRBlock]:
        if anchor is None:
            return []
        
        candidates = [
            block for block in self.blocks
            if block is not anchor
            and abs(block.center_y - anchor.center_y)
                <= max(anchor.height, block.height) * tolerance
        ]

        return sorted(
            candidates,
            key=lambda block: block.x_min,
        )