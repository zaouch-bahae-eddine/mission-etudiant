from pydantic import BaseModel, Field, ConfigDict


class IdentityDocument(BaseModel):

    model_config = ConfigDict(extra="forbid")

    last_name: str | None = Field(
        description="Surname / NOMS. Usually uppercase."
    )

    first_name: str | None = Field(
        description="Given names / Prénoms / Forenames. After surname."
    )

    date_of_birth: str | None = Field(
        description="DATE DE NAISSANCE / Date de naissance / Birth date"
    )

    nationality: str | None = Field(
        description="NATIONALITE / NAT. / Holder's nationality"
    )

    sex: str | None = Field(
        description="Sexe / Sex"
    )
    personal_number: str | None = Field(
        description=(
            "Number directly after NUMÉRO PERSONNEL / PERSONAL NUMBER. "
            "At least 10 digits, numbers only."
        )
    )

    document_number: str | None = Field(
        description=(
            "Alphanumeric identifier in the document header. "
            "Often repeated. Not the personal number."
        )
    )

    document_type: str | None = Field(
        description="Main title in the document header."
    )

    type_of_permit: str | None = Field(
        description="Permit subtype: PLURIANNUELLE, TEMPORAIRE, etc."
    )
    
    issuing_country: str | None = Field(
        description="Three-letter country code in the document header."
    )

    expiration_date: str | None = Field(
        description="Valable jusqu'au / Valid until"
    )

    mrz_lines: list[str] = Field(
        description=(
            "Complete MRZ lines of 30, 36 or 44 characters. "
            "Only A-Z, 0-9 and < are allowed. "
            "At least one line MUST contain <. "
            "MUST return [] if absent."
        )
    )