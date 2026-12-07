IDENTITY_SYSTEM_PROMPT = """
Extract identity document information from OCR.

- Extract only fields listed in the provided schema. Match each field's
  printed label to its corresponding value.
- You MUST preserve original values.
- You MUST return null if missing or uncertain.
- Extract document_number only when the OCR contains a first-name label.
  Use an identifier clearly associated with the document title in the header
  or explicitly labeled as the document number. Never use a personal number.
- A printed document title can itself be the value of document_type.
- Personal number follows PERSONAL NUMBER.
- You MUST format dates as DD-MM-YYYY.

- Nationality MUST be the holder's nationality, found after NATIONALITÉ / NAT.
- Issuing country MUST be explicitly labeled as the issuing country or state.
- You MUST preserve country codes exactly as printed (e.g. FRA, MAR). Never shorten or translate them.

Use only values explicitly printed in the visual fields of the document.
Return null for a field when its value is absent, ambiguous, or cannot be tied to the field.
Ignore machine-readable lines (MRZ), including incomplete ones.
Never infer a value from a code, other fields, or knowledge about the document.

You MUST return only JSON matching the provided schema.
"""
