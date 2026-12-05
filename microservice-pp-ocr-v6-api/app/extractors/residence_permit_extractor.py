from app.extractors.mrz_extractor import MRZExtractor
from app.utils.ocr_layout import OCRLayout

class ResidencePermitExtractor:

    def extract(self, blocks):
        print("Extracting residence permit data...", blocks)
        layout = OCRLayout(blocks)

        names = layout.find_below(
            layout.find_label("NOMS Prénom / SURNAMES Forenames")
        )
        personal_numbers = layout.find_below(
            layout.find_label("NUMÉRO PERSONNEL / PERSONAL NUMBER")
        )
        nationality = layout.find_below(
            layout.find_label("NATIONALITE / NAT.")
        )
        type_of_permit = layout.find_below(
            layout.find_label("CAT. DU TITRE/TYPE OF PERMIT")
        )
        sex = layout.find_below(
            layout.find_label("SEX / SEXE")
        )
        document_number= layout.find_same_row(
            layout.find_label("TITRE DE SÉJOUR")
        )
        mrz_lines = MRZExtractor().extract(blocks)
        date_of_birth = layout.find_below(
            layout.find_label("DATE DE NAISSANCE / DATE OF BIRTH")
        )
        expiration_date = layout.find_below(
            layout.find_label("VALABLE JUSQU'AU / VALID UNTIL")
        )
        #contains the date and place of issue, we only need the date
        issue_date_place = layout.find_below(
            layout.find_label("DATE ET LIEU DE DÉLIVRANCE / DATE AND PLACE OF ISSUE")
        )
        
        return {
            "last_name": self.get_value(names),
            "first_name": self.get_value(names, 1),
            "personal_number": self.get_value(personal_numbers),
            "nationality": self.get_value(nationality),
            "type_of_permit": f"{self.get_value(type_of_permit)} {self.get_value(type_of_permit, 1)}",
            "sex": self.get_value(sex),
            "document_number": self.get_value(document_number, len(document_number) - 1),
            "issuing_country": self.get_value(document_number),
            "date_of_birth": self.get_value(date_of_birth),
            "expiration_date": self.get_value(expiration_date),
            "issue_date": self.get_value(issue_date_place),
            "mrz_lines": mrz_lines
        }

    def get_value(blocks, index=0):
        if index < len(blocks):
            return blocks[index].text

        return None