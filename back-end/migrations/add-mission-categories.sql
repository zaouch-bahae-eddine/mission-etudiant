BEGIN;

-- Categories --
CREATE TABLE IF NOT EXISTS
    mission_categories (
        id SERIAL PRIMARY KEY,
        name VARCHAR(50) NOT NULL,
        CONSTRAINT unique_mission_category_name UNIQUE (name)
    );

INSERT INTO
    mission_categories (name)
VALUES
    ('Bricolage et petits travaux'),
    ('Jardinage'),
    ('Déménagement et manutention'),
    ('Ménage et entretien'),
    ('Garde d''enfants'),
    ('Garde d''animaux'),
    ('Soutien scolaire et cours particuliers'),
    ('Informatique et numérique'),
    ('Livraison et courses'),
    ('Aide administrative'),
    ('Aide à la personne'),
    ('Restauration et hôtellerie'),
    ('Événementiel et animation'),
    ('Vente et commerce'),
    ('Photographie et vidéo'),
    ('Graphisme et création'),
    ('Communication et réseaux sociaux'),
    ('Rédaction et traduction'),
    ('Transport et accompagnement'),
    ('Montage de meubles'),
    ('Couture et retouches'),
    ('Sport et loisirs'),
    ('Distribution et promotion'),
    ('Logistique et inventaire'),
    ('Autres services') ON CONFLICT (name) DO NOTHING;

ALTER TABLE missions ADD COLUMN IF NOT EXISTS category_id INTEGER;
DO $$
BEGIN
    ALTER TABLE missions ADD CONSTRAINT missions_category_id_fkey
        FOREIGN KEY (category_id) REFERENCES mission_categories (id) ON DELETE SET NULL;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END;
$$;

COMMIT;
