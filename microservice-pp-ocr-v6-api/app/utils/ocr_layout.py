from app.models.ocr_block import OCRBlock
from rapidfuzz import fuzz
import re
import unicodedata

class OCRLayout:

    def __init__(self, blocks: list[OCRBlock]):
        self.blocks = blocks

    @staticmethod
    def _normalize_with_map(text: str):
        """
        Normalise le texte en conservant les indices
        des caractères d'origine.
        """
        normalized_chars = []
        original_indices = []

        for index, char in enumerate(text):
            decomposed = unicodedata.normalize("NFKD", char)

            for c in decomposed:
                if unicodedata.combining(c):
                    continue

                c = c.upper()

                if not c.isalnum():
                    c = " "

                for normalized_char in c:
                    if normalized_char == " ":
                        if not normalized_chars:
                            continue

                        if normalized_chars[-1] == " ":
                            continue

                    normalized_chars.append(normalized_char)
                    original_indices.append(index)

        # Supprimer les espaces finaux
        while normalized_chars and normalized_chars[-1] == " ":
            normalized_chars.pop()
            original_indices.pop()

        return "".join(normalized_chars), original_indices

    @staticmethod
    def _character_weight(char: str) -> float:
        """
        Estimation relative de la largeur d'un caractère.
        """
        if char.isspace():
            return 0.45

        if char in "ilI1|!":
            return 0.45

        if char in "mwMW@":
            return 1.45

        if char in ".,:;'":
            return 0.35

        if char.isupper():
            return 1.1

        if char.isdigit():
            return 0.95

        return 1.0

    def _character_positions(self, block):
        """
        Calcule les positions X cumulées de tous
        les caractères du bloc.
        """
        text = block.text

        weights = [
            self._character_weight(char)
            for char in text
        ]

        total_weight = sum(weights)

        if total_weight == 0:
            return [block.x_min] * (len(text) + 1)

        scale = block.width / total_weight

        positions = [float(block.x_min)]

        for weight in weights:
            positions.append(
                positions[-1] + weight * scale
            )

        positions[-1] = float(block.x_max)

        return positions

    def cutOutBlocks(
        self,
        label_list: list[str],
        threshold: int = 88,
        *,
        aliases: dict[str, tuple[str, ...]] | None = None,
    ) -> list["OCRBlock"]:

        # 1. Préparer les labels
        labels = {}

        for label in label_list:
            normalized, _ = self._normalize_with_map(label)

            if normalized:
                labels[normalized] = label

        if aliases:
            for label in label_list:
                for alias in aliases.get(label, ()):
                    normalized, _ = self._normalize_with_map(alias)
                    if normalized:
                        labels.setdefault(normalized, label)

        result = []

        for block in self.blocks:

            if not block.text or not labels:
                result.append(block)
                continue

            # 2. Normaliser le bloc
            normalized_text, index_map = (
                self._normalize_with_map(block.text)
            )

            if not normalized_text:
                result.append(block)
                continue

            # 3. Identifier les mots et leurs positions
            words = list(
                re.finditer(r"\S+", normalized_text)
            )

            candidates = []

            # 4. Chercher les labels
            for normalized_label, original_label in labels.items():

                label_word_count = len(
                    normalized_label.split()
                )

                # Tolérance d'un mot supplémentaire ou manquant
                min_words = max(1, label_word_count - 1)
                max_words = label_word_count + 1

                for start_word in range(len(words)):

                    for count in range(
                        min_words,
                        max_words + 1,
                    ):
                        end_word = start_word + count

                        if end_word > len(words):
                            continue

                        start = words[start_word].start()
                        end = words[end_word - 1].end()

                        candidate_text = normalized_text[start:end]

                        # Les labels très courts doivent être exacts
                        if len(normalized_label) <= 4:
                            score = (
                                100
                                if candidate_text == normalized_label
                                else 0
                            )
                        else:
                            score = fuzz.ratio(
                                normalized_label,
                                candidate_text,
                            )

                        if score < threshold:
                            continue

                        original_start = index_map[start]
                        original_end = index_map[end - 1] + 1

                        candidates.append({
                            "start": original_start,
                            "end": original_end,
                            "label": original_label,
                            "score": score,
                            "length": len(normalized_label),
                        })

            # 5. Prioriser les meilleures correspondances
            candidates.sort(
                key=lambda match: (
                    -match["score"],
                    -match["length"],
                    match["start"],
                )
            )

            matches = []

            for candidate in candidates:

                overlaps = any(
                    candidate["start"] < match["end"]
                    and candidate["end"] > match["start"]
                    for match in matches
                )

                if not overlaps:
                    matches.append(candidate)

            # Ne découper que les blocs multi-labels
            if len(matches) < 2:
                result.append(block)
                continue

            # 6. Calculer les positions une seule fois
            positions = self._character_positions(block)

            # 7. Créer les nouveaux blocs
            for match in sorted(
                matches,
                key=lambda m: m["start"],
            ):
                x_min = round(positions[match["start"]])
                x_max = round(positions[match["end"]])

                result.append(
                    OCRBlock(
                        text=match["label"],
                        confidence=block.confidence,
                        box=[
                            x_min,
                            block.y_min,
                            x_max,
                            block.y_max,
                        ],
                    )
                )

        self.blocks = result


    def normalize_text(self, text: str) -> str:
        text = unicodedata.normalize("NFD", text)

        text = "".join(
            char for char in text
            if not unicodedata.combining(char)
        )

        return re.sub(r"[^A-Z0-9]", "", text.upper())

    def find_label(
        self,
        label: str,
        threshold: float = 85.0,
    ) -> OCRBlock | None:
        print(f"my label {label}")
        normalized_label = self.normalize_text(label)

        if not normalized_label:
            return None

        best_block = None
        best_score = 0.0

        for block in self.blocks:

            text = self.normalize_text(block.text)

            if not text:
                continue

            # Correspondance exacte après normalisation
            if normalized_label in text:
                return block

            # Correspondance approximative
            score = fuzz.ratio(
                normalized_label,
                text
            )

            if score > best_score:
                best_score = score
                best_block = block

        if best_score >= threshold:
            return best_block

        return None

    def find_below(
        self,
        anchor: OCRBlock | None,
        min_overlap: float = 0.5,
        x_margin: float = 10,
        limit: int = 1,
        *,
        y_overlap_tolerance: float = 0.0,
    ) -> list[OCRBlock]:
        print(f"block list bellow to search in {[block.text for block in self.blocks ]}")
        if anchor is None or limit <= 0:
            return []

        margin = anchor.width * x_margin

        x_min = anchor.x_min - margin
        x_max = anchor.x_max + margin
        search_width = x_max - x_min
        earliest_y = anchor.y_max - anchor.height * y_overlap_tolerance

        candidates = []

        for block in self.blocks:

            if block is anchor:
                continue

            if block.y_min < earliest_y or block.y_max <= anchor.y_max:
                continue

            overlap = max(
                0,
                min(block.x_max, x_max)
                - max(block.x_min, x_min)
            )

            min_width = min(block.width, search_width)

            if min_width <= 0:
                continue

            if overlap / min_width >= min_overlap:
                candidates.append(block)

        candidates.sort(key=lambda block: block.y_min)
        print(f"condidates : {candidates}")
        return candidates[:limit]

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
