from pydantic import BaseModel, ConfigDict, Field


class IdentityDocument(BaseModel):
    
    model_config = ConfigDict(extra="forbid")
    
    first_name: str | None
    last_name: str | None
    date_of_birth: str | None
    nationality: str | None
    sex: str | None
    document_type: str | None
    document_number: str | None
    issuing_country: str | None
    issue_date: str | None
    expiration_date: str | None
    personal_number: str | None
    type_of_permit: str | None
    mrz_lines: list[str] = Field(
    default_factory=list,
    description=(
        "Raw MRZ lines in their original order. "
        "Preserve every character, including '<'. "
        "Return an empty list if no MRZ is detected."
    )
)
