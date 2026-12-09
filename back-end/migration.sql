CREATE TABLE
    users (
        id SERIAL PRIMARY KEY,
        first_name VARCHAR(100) NOT NULL,
        last_name VARCHAR(100) NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        email_verified_at TIMESTAMPTZ,
        password_hash VARCHAR(255) NOT NULL,
        phone VARCHAR(13),
        phone_verified_at TIMESTAMPTZ,
        avatar_key TEXT,
        city VARCHAR(100),
        postal_code VARCHAR(10),
        provider VARCHAR(20) DEFAULT NULL,
        user_provider_id VARCHAR(100) DEFAULT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW (),
        updated_at TIMESTAMPTZ DEFAULT NOW ()
    );

CREATE TABLE
    missions (
        id SERIAL PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        description TEXT NOT NULL,
        datetime TIMESTAMPTZ NOT NULL,
        price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
        location VARCHAR(255) NOT NULL,
        author_id INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
        created_at TIMESTAMPTZ DEFAULT NOW (),
        updated_at TIMESTAMPTZ DEFAULT NOW (),
        deleted_at TIMESTAMPTZ
    );

CREATE TABLE
    student_profiles (
        user_id INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        bio TEXT,
        university VARCHAR(255),
        study_field VARCHAR(255),
        study_level VARCHAR(100),
        has_driving_license BOOLEAN DEFAULT FALSE,
        has_vehicle BOOLEAN DEFAULT FALSE,
        travel_radius_km INTEGER DEFAULT 10 CHECK (travel_radius_km >= 0),
        hourly_rate DECIMAL(10, 2) CHECK (hourly_rate >= 0),
        experience TEXT,
        is_available BOOLEAN DEFAULT TRUE,
        student_verified_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW (),
        updated_at TIMESTAMPTZ DEFAULT NOW ()
    );

CREATE TABLE
    student_availabilities (
        id SERIAL PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES student_profiles (user_id) ON DELETE CASCADE,
        day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
        start_time TIME NOT NULL,
        end_time TIME NOT NULL,
        CHECK (end_time > start_time)
    );

CREATE TABLE
    skills (id SERIAL PRIMARY KEY, name VARCHAR(255) NOT NULL);

CREATE TABLE
    student_skills (
        student_id INTEGER NOT NULL REFERENCES student_profiles (user_id) ON DELETE CASCADE,
        skill_id INTEGER NOT NULL REFERENCES skills (id),
        PRIMARY KEY (student_id, skill_id)
    );

CREATE TABLE
    reviews (
        id SERIAL PRIMARY KEY,
        mission_id INTEGER NOT NULL REFERENCES missions (id),
        reviewer_id INTEGER NOT NULL REFERENCES users (id),
        reviewed_id INTEGER NOT NULL REFERENCES users (id),
        rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
        comment TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW (),
        CHECK (reviewer_id <> reviewed_id),
        UNIQUE (mission_id, reviewer_id, reviewed_id)
    );

-- verification status type
CREATE TYPE verification_status AS ENUM (
    -- Documents reçus, job à exécuter --
    'PENDING',
    -- L’OCR et les contrôles automatiques sont en cours.
    'PROCESSING',
    -- Les contrôles automatiques sont terminés et satisfaits.
    'AUTO_CHECK_PASSED',
    -- Intervention humaine nécessaire
    'MANUAL_REVIEW',
    -- Nouveaux documents demandés
    'RESUBMISSION_REQUIRED',
    -- Vérification approuvée au niveau défini --
    'VERIFIED',
    -- Demande refusée avec motif --
    'REJECTED',
    -- Échec technique à reprendre --
    'TECHNICAL_ERROR'
);

-- validation identity student --
CREATE TABLE
    student_verifications (
        id SERIAL PRIMARY KEY,
        user_id BIGINT NOT NULL REFERENCES users (id),
        status verification_status NOT NULL DEFAULT 'PENDING',
        decision_reason VARCHAR(100),
        attempts INTEGER NOT NULL DEFAULT 0,
        processed_at TIMESTAMPTZ,
        expires_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW (),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW ()
    );

-- -- student documents -- --
-- type of document --
CREATE TYPE verification_document_type AS ENUM ('IDENTITY_DOCUMENT', 'SCHOOL_CERTIFICATE');

CREATE TABLE
    verification_documents (
        id SERIAL PRIMARY KEY,
        verification_id BIGINT NOT NULL REFERENCES student_verifications (id),
        document_type verification_document_type NOT NULL,
        object_key TEXT NOT NULL,
        file_extension VARCHAR(10) NOT NULL CHECK (file_extension IN ('pdf', 'jpg', 'jpeg', 'png')),
        deleted_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW ()
    );

-- Mission Applications--
CREATE TYPE mission_application_status AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'WITHDRAWN');

CREATE TABLE
    mission_applications (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        mission_id BIGINT NOT NULL REFERENCES missions (id) ON DELETE CASCADE,
        user_id BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        status mission_application_status NOT NULL DEFAULT 'PENDING',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW (),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW (),
        CONSTRAINT unique_mission_application UNIQUE (mission_id, user_id)
    );

CREATE INDEX idx_mission_applications_user ON mission_applications (user_id);


-- MESSAGING --

CREATE TABLE conversations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    mission_id BIGINT NOT NULL REFERENCES missions(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE conversation_participants (
    conversation_id BIGINT NOT NULL
        REFERENCES conversations(id),

    user_id BIGINT NOT NULL
        REFERENCES users(id),

    last_read_message_id BIGINT,
    last_read_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,

    PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE messages (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    conversation_id BIGINT NOT NULL REFERENCES conversations(id),
    sender_id BIGINT NOT NULL REFERENCES users(id),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_messages_history
ON messages(conversation_id, id DESC);

