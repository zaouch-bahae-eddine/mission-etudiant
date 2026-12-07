IDENTITY_SYSTEM_PROMPT = """
Extract identity document information from OCR.

- You MUST match labels to their corresponding values.
- You MUST preserve original values.
- You MUST return null if missing or uncertain.
- Document number is located in the header.
- Personal number follows PERSONAL NUMBER.
- You MUST format dates as DD-MM-YYYY.

- Nationality MUST be the holder's nationality, found after NATIONALITÉ / NAT.
- Issuing country MUST be the country code in the document header.
- You MUST preserve country codes exactly as printed (e.g. FRA, MAR). Never shorten or translate them.

MRZ RULES:
- MRZ lines MUST contain only A-Z, 0-9 and <.
- MRZ lines MUST be exactly 30, 36 or 44 characters long.
- At least one MRZ line MUST contain the character <.
- You MUST NOT include normal text, labels, names or dates.
- You MUST NOT combine separate OCR blocks to invent MRZ lines.
- You MUST return [] if no valid MRZ is found.

You MUST return only JSON matching the provided schema.
"""