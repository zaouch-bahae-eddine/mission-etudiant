from app.utils.ocr_layout import OCRLayout

class ResidencePermitExtractor:

    def extract(self, blocks):
        layout = OCRLayout(blocks)

        names = layout.find_below(
            layout.find_label("SURNAMES")
        )
        personal_numbers = layout.find_below(
            layout.find_label("PERSONAL NUMBER")
        )
        nationality = layout.find_below(
            layout.find_label("NATIONALITE / NAT.")
        )
        type_of_permit = layout.find_below(
            layout.find_label("CAT, DU TITRE /TYPE OF PERMIT")
        )
        sex = layout.find_below(
            layout.find_label("SEX / SEXE")
        )
        document_number= layout.find_same_row(
            layout.find_label("TITRE DE SEJOUR")
        )
        
        return {
            "last_name": self.get_value(names, 0),
            "first_name": self.get_value(names, 1),
            "personal_number": self.get_value(
                personal_numbers, 0
            ),
            "nationality": self.get_value(nationality, 0),
            "type_of_permit": f"{self.get_value(type_of_permit, 0)} {self.get_value(type_of_permit, 1)}",
            "sex": self.get_value(sex, 0),
            "document_number": self.get_value(document_number, len(document_number) - 1)
        }

    def get_value(blocks, index=0):
        if index < len(blocks):
            return blocks[index].text

        return None