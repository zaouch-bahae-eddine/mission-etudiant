from dataclasses import dataclass


@dataclass
class OCRBlock:
    text: str
    confidence: float
    box: list[int]

    @property
    def x_min(self):
        return self.box[0]

    @property
    def y_min(self):
        return self.box[1]

    @property
    def x_max(self):
        return self.box[2]

    @property
    def y_max(self):
        return self.box[3]

    @property
    def center_x(self):
        return (self.x_min + self.x_max) / 2

    @property
    def center_y(self):
        return (self.y_min + self.y_max) / 2

    @property
    def width(self):
        return self.x_max - self.x_min

    @property
    def height(self):
        return self.y_max - self.y_min