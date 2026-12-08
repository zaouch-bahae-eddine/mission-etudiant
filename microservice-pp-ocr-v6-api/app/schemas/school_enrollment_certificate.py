from pydantic import BaseModel, ConfigDict, Field


class SchoolEnrollmentCertificate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    first_name: str | None = Field(description="The student's given name(s).")
    last_name: str | None = Field(description="The student's family name.")
    university: str | None = Field(description="The institution issuing the certificate.")
    academic_year: str | None = Field(description="The school or academic year shown on the certificate.")
    document_date: str | None = Field(description="The certificate's issue date in DD-MM-YYYY format.")
    study_level: str | None = Field(description="The stated level of study, such as L1 or L2 or L3 or Master 1 or Master 2.")
