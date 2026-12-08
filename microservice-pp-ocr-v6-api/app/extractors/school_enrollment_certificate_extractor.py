import re
import unicodedata


NAME_LABEL = re.compile(
    r"(?P<label>nom(?: de famille| de naissance)?|surname|last name|family name|"
    r"pr[ée]noms?|given names?|forenames?|first names?)"
    r"(?:\s*[:：]\s*|\s*$)(?P<value>.*)",
    re.IGNORECASE,
)
NAME_VALUE = re.compile(r"[^\W\d_]+(?:[ '\u2019-]+[^\W\d_]+)*")
LEVEL_CODE = re.compile(r"\b(L|M(?:aster)?)\s*([1-9])\b", re.IGNORECASE)


def labeled_student_names(ocr_text: str) -> dict[str, set[str]]:
    names: dict[str, set[str]] = {"first_name": set(), "last_name": set()}
    lines = [line.strip() for line in ocr_text.splitlines() if line.strip()]
    for index, line in enumerate(lines):
        match = NAME_LABEL.fullmatch(line)
        if match is None:
            continue

        value = match["value"].strip()
        if not value and index + 1 < len(lines):
            value = lines[index + 1]
        if not NAME_VALUE.fullmatch(value) or NAME_LABEL.fullmatch(value):
            continue

        label = match["label"].casefold()
        field = (
            "first_name"
            if label.startswith(("pr", "given", "forename", "first"))
            else "last_name"
        )
        names[field].add(value)
    return names


def normalize_study_level(value: str | None) -> str | None:
    if not value:
        return None

    codes = {(degree[0].upper(), year) for degree, year in LEVEL_CODE.findall(value)}
    if len(codes) == 1:
        degree, year = codes.pop()
        if degree == "M":
            return f"Master {year}"
        return f"L{year}"
    return value.strip() or None


def name_tokens(value: str | None) -> set[str]:
    return set(re.findall(r"[^\W\d_]+", unicodedata.normalize("NFC", value or "").casefold()))
