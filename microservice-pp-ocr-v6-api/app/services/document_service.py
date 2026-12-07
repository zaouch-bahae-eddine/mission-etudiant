from app.services.llm_service import LLMService
from app.services.ocr_service import OCRService
from app.schemas.identity_document import IdentityDocument
from app.prompts.identity import IDENTITY_SYSTEM_PROMPT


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

        prompt = self.ocr_service.extract_text(file_path)

        result = self.llm_service.generate(
            system=IDENTITY_SYSTEM_PROMPT,
            prompt=prompt,
            schema=IdentityDocument.model_json_schema()
        )

        return IdentityDocument.model_validate(result)
