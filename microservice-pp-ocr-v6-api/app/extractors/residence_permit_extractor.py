from app.extractors.mrz_extractor import MRZExtractor
from app.utils.ocr_layout import OCRLayout

class ResidencePermitExtractor:

    def extract(self, blocks):
        print("blocks before...", blocks)
        layout = OCRLayout(blocks)
        layout.cutOutBlocks([
            "NOMS Prénom / SURNAMES Forenames",
            "NUMÉRO PERSONNEL / PERSONAL NUMBER",
            "NATIONALITE / NAT.",
            "CAT. DU TITRE/TYPE OF PERMIT",
            "SEX / SEXE",
            "TITRE DE SÉJOUR",
            "DATE DE NAISSANCE / DATE OF BIRTH",
            "VALABLE JUSQU'AU / VALID UNTIL",
            "DATE ET LIEU DE DÉLIVRANCE / DATE AND PLACE OF ISSUE"
        ], aliases={
            "SEX / SEXE": ("SEXE / SEX",),
            "DATE DE NAISSANCE / DATE OF BIRTH": ("DATE DE NAISSANCE / BIRTH DATE",),
        })
        print("blocks AFTER...\n", [(block.text, block.box) for block in layout.blocks])
        names = layout.find_below(
            layout.find_label("NOMS Prénom / SURNAMES Forenames"),
            limit=2,
        )
        personal_numbers = layout.find_below(
            layout.find_label("NUMÉRO PERSONNEL / PERSONAL NUMBER"),
            x_margin=0,
            y_overlap_tolerance=0.5,
        )
        nationality = layout.find_below(
            layout.find_label("NATIONALITE / NAT."),
            x_margin=0,
            y_overlap_tolerance=0.5,
        )
        type_of_permit = layout.find_below(
            layout.find_label("CAT. DU TITRE/TYPE OF PERMIT"),
            x_margin=0,
            limit=2,
            y_overlap_tolerance=0.5,
        )
        sex = layout.find_below(
            layout.find_label("SEX / SEXE"),
            x_margin=0,
            y_overlap_tolerance=0.5,
        )
        document_number= layout.find_same_row(
            layout.find_label("TITRE DE SÉJOUR")
        )
        mrz_lines = MRZExtractor().extract(blocks)
        date_of_birth = layout.find_below(
            layout.find_label("DATE DE NAISSANCE / DATE OF BIRTH"),
            x_margin=0,
            y_overlap_tolerance=0.5,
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
            "type_of_permit": " ".join(block.text for block in type_of_permit) or None,
            "sex": self.get_value(sex),
            "document_number": self.get_value(document_number, len(document_number) - 1),
            "issuing_country": self.get_value(document_number),
            "date_of_birth": self.get_value(date_of_birth),
            "expiration_date": self.get_value(expiration_date),
            "issue_date": self.get_value(issue_date_place),
            "mrz_lines": mrz_lines
        }

    @staticmethod
    def get_value(blocks, index=0):
        if -len(blocks) <= index < len(blocks):
            return blocks[index].text

        return None
