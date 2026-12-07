import re
import unicodedata

from app.services.llm_service import LLMService
from app.services.ocr_service import OCRService
from app.schemas.identity_document import IdentityDocument
from app.prompts.identity import IDENTITY_SYSTEM_PROMPT


MRZ_CHARACTERS = re.compile(r"[A-Z0-9<]+")
MRZ_LINE_LENGTHS = {30, 36, 44}
# Match the structured data row even when it contains no filler characters.
MRZ_DATA_LINE = re.compile(
    r"(?:[A-Z0-9<]{9}[0-9<][A-Z<]{3}[0-9<]{6}[0-9<][MF<X]"
    r"[0-9<]{6}[0-9<][A-Z0-9<]{8}(?:[A-Z0-9<]{8})?"
    r"|[0-9<]{6}[0-9<][MF<X][0-9<]{6}[0-9<][A-Z<]{3}[A-Z0-9<]{11}[0-9<])"
)
DOCUMENT_TITLE = (
    r"titre de sejour|carte de sejour|residence permit|residence card|"
    r"passeport|passport|carte (?:nationale )?d[' ]identite|identity card"
)
FIRST_NAME_LABEL = r"prenoms?|forenames?|given names?|first name"
FIELD_LABELS = {
    "last_name": r"noms?|surnames?|last name|family name",
    "first_name": FIRST_NAME_LABEL,
    "date_of_birth": r"date de naissance|date of birth|birth date|dob",
    "nationality": r"nationalite|nationality|nat",
    "sex": r"sexe?",
    "personal_number": r"numero personnel|personal number",
    "document_number": FIRST_NAME_LABEL,
    "document_type": rf"{DOCUMENT_TITLE}|type de document|document type",
    "type_of_permit": r"cat(?:egorie)?\.? du titre|type of permit|type de titre",
    "issuing_country": r"pays (?:de delivrance|emetteur)|issuing (?:country|state)",
    "expiration_date": (
        r"valable jusqu[' ]au|valid until|date d[' ]expiration|"
        r"date of expir(?:y|ation)|expir(?:y|ation) date"
    ),
}


class DocumentService:

    def __init__(
        self,
        ocr_service: OCRService,
        llm_service: LLMService
    ):
        self.ocr_service = ocr_service
        self.llm_service = llm_service

    def extract_identity(
        self,
        file_path: str
    ) -> IdentityDocument:

        ocr_text = self.ocr_service.extract_text(file_path)
        mrz_lines = []
        visible_lines = []
        for line in ocr_text.split("\n"):
            normalized = "".join(line.split()).upper()
            if not normalized:
                continue
            if MRZ_CHARACTERS.fullmatch(normalized) and (
                ("<" in normalized and len(normalized) in MRZ_LINE_LENGTHS)
                or ("<<" in normalized and len(normalized) >= 20)
                or MRZ_DATA_LINE.fullmatch(normalized)
            ):
                mrz_lines.append(line)
            else:
                visible_lines.append(line)

        prompt = "\n".join(visible_lines)
        normalized_prompt = "".join(
            char for char in unicodedata.normalize("NFD", prompt.casefold())
            if not unicodedata.combining(char)
        ).replace("’", "'")
        normalized_prompt = re.sub(r"[^\S\n]+", " ", normalized_prompt)
        eligible_fields = [
            field for field, labels in FIELD_LABELS.items()
            if re.search(rf"\b(?:{labels})\b", normalized_prompt)
        ]

        values = dict.fromkeys(IdentityDocument.model_fields)
        values["mrz_lines"] = mrz_lines
        if eligible_fields:
            schema = IdentityDocument.model_json_schema()
            schema["properties"] = {
                field: schema["properties"][field] for field in eligible_fields
            }
            schema["required"] = eligible_fields
            result = self.llm_service.generate(
                system=IDENTITY_SYSTEM_PROMPT,
                prompt=prompt,
                schema=schema,
            )
            values.update({field: result.get(field) for field in eligible_fields})

        return IdentityDocument.model_validate(values)
