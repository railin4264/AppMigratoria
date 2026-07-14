-- ============================================================================
-- IMMIGRA AI - Modelo de Datos Canónico
-- Diseñado a partir del catálogo real de campos extraído de:
--   - Form I-130 (Edition 04/01/24) - 450 campos, 12 páginas
--   - Form I-130A (Edition 04/01/24) - 194 campos, 6 páginas
--
-- Principio de diseño: el modelo NO se parece al PDF. El PDF es una vista
-- (proyección) del modelo. Cada tabla aquí sirve para I-130, I-130A, y
-- futuros formularios (I-485, I-864) sin recapturar datos.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. CONTROL DE EDICIONES DE FORMULARIOS (el corazón del "siempre actualizado")
-- ----------------------------------------------------------------------------

CREATE TABLE form_editions (
    id                  SERIAL PRIMARY KEY,
    form_code           VARCHAR(20)  NOT NULL,        -- 'I-130', 'I-130A', 'I-485'...
    edition_date        DATE         NOT NULL,        -- '2024-04-01' (impresa en el pie de página)
    expiration_date      DATE,                         -- '2027-02-28' (OMB expiration)
    is_active           BOOLEAN      NOT NULL DEFAULT false,
    superseded_date      DATE,                         -- fecha en que USCIS deja de aceptar esta edición (si se conoce)
    source_pdf_path      TEXT         NOT NULL,        -- ruta al PDF oficial descargado
    checked_at           TIMESTAMPTZ  NOT NULL DEFAULT now(), -- última vez que el monitor verificó uscis.gov
    notes                TEXT,
    UNIQUE (form_code, edition_date)
);

-- Solo puede haber UNA edición activa por form_code a la vez
CREATE UNIQUE INDEX one_active_edition_per_form
    ON form_editions (form_code) WHERE is_active;

-- Catálogo de campos por edición: esto es exactamente el CSV que generamos
-- del PDF real. Es la capa de mapeo versionada de la que hablamos antes.
CREATE TABLE form_field_catalog (
    id                  SERIAL PRIMARY KEY,
    form_edition_id     INTEGER      NOT NULL REFERENCES form_editions(id),
    field_id            TEXT         NOT NULL,        -- 'form1[0].#subform[1].Pt2Line5a_FamilyName[0]'
    page_number         INTEGER      NOT NULL,
    part_number         INTEGER,                       -- 2 (nulo en campos de header/footer)
    line_number         VARCHAR(10),                    -- '5a', '18', '40b'
    field_type          VARCHAR(20)  NOT NULL,        -- 'text' | 'checkbox' | 'radio_group' | 'choice'
    checked_value        TEXT,                          -- '/Y', '/APT ', '/BLK' (solo checkboxes)
    semantic_path        TEXT         NOT NULL,        -- 'petitioner.other_names[0].family_name' <- clave de mapeo
    notes                TEXT,
    UNIQUE (form_edition_id, field_id)
);

CREATE INDEX idx_field_catalog_semantic ON form_field_catalog (form_edition_id, semantic_path);

-- ----------------------------------------------------------------------------
-- 1. CASO Y ROLES
-- ----------------------------------------------------------------------------

CREATE TABLE cases (
    id                  SERIAL PRIMARY KEY,
    case_type           VARCHAR(20)  NOT NULL DEFAULT 'I-130', -- extensible: 'I-130'|'I-485'|...
    relationship_type   VARCHAR(20)  NOT NULL,        -- 'spouse'|'parent'|'child'|'sibling'
    -- Part 1, Item 2 (solo aplica si relationship_type = 'child' o 'parent')
    child_relationship_detail VARCHAR(40),             -- 'born_in_wedlock'|'stepchild'|'born_out_of_wedlock'|'adopted'
    -- Part 1, Item 3 (solo si relationship_type = 'sibling')
    siblings_related_by_adoption BOOLEAN,
    status               VARCHAR(20)  NOT NULL DEFAULT 'draft', -- 'draft'|'in_review'|'ready'|'filed'
    priority_date        DATE,
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Toda persona que aparece en el expediente: peticionario, beneficiario,
-- padres, cónyuges previos, hijos del beneficiario, intérprete, preparador.
-- Una sola tabla de personas evita duplicar el mismo humano en 5 tablas.
CREATE TABLE persons (
    id                  SERIAL PRIMARY KEY,
    family_name         VARCHAR(100) NOT NULL,
    given_name          VARCHAR(100) NOT NULL,
    middle_name         VARCHAR(100),
    date_of_birth        DATE,
    country_of_birth     VARCHAR(100),
    city_of_birth        VARCHAR(100),
    sex                  CHAR(1),                       -- 'M'|'F'
    a_number             VARCHAR(9),                    -- Alien Registration Number (sin el prefijo 'A-')
    uscis_online_account VARCHAR(20),
    ssn                  VARCHAR(9),                    -- cifrar en reposo (ver nota de seguridad al final)
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Une una persona a un caso con un rol específico. La MISMA persona puede
-- tener distintos roles en distintos casos (ej. un preparador con 30 casos).
CREATE TABLE case_participants (
    id                  SERIAL PRIMARY KEY,
    case_id             INTEGER      NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    person_id           INTEGER      NOT NULL REFERENCES persons(id),
    role                 VARCHAR(20)  NOT NULL,        -- 'petitioner'|'beneficiary'|'interpreter'|'preparer'
    UNIQUE (case_id, role, person_id)
);

-- Otros nombres usados (Part 2 Item 5 / Part 4 Item 5 / I-130A no aplica) - repetible
CREATE TABLE person_other_names (
    id                  SERIAL PRIMARY KEY,
    person_id           INTEGER      NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    family_name         VARCHAR(100),
    given_name          VARCHAR(100),
    middle_name         VARCHAR(100),
    sequence             SMALLINT     NOT NULL DEFAULT 1  -- el PDF solo imprime 1 fila; extras van a Part 9
);

-- ----------------------------------------------------------------------------
-- 2. DIRECCIONES (historial de 5 años - petitioner, beneficiary, y I-130A)
-- ----------------------------------------------------------------------------

CREATE TABLE addresses (
    id                  SERIAL PRIMARY KEY,
    person_id           INTEGER      NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    address_kind         VARCHAR(20)  NOT NULL,        -- 'mailing'|'physical_history'|'us_intended'|'foreign_current'|'last_cohabitation'
    in_care_of_name       VARCHAR(150),                  -- solo mailing (Pt2Line10)
    street_number_name   VARCHAR(150) NOT NULL,
    unit_type            VARCHAR(3),                    -- 'APT'|'STE'|'FLR'
    unit_number           VARCHAR(20),
    city_or_town          VARCHAR(100) NOT NULL,
    state                 VARCHAR(2),                    -- solo direcciones en EE.UU.
    zip_code              VARCHAR(10),
    province              VARCHAR(100),
    postal_code           VARCHAR(20),
    country               VARCHAR(100) NOT NULL,
    date_from             DATE,
    date_to               DATE,                          -- NULL = actual/presente
    is_current            BOOLEAN      NOT NULL DEFAULT false,
    sequence              SMALLINT     NOT NULL          -- orden de aparición: 1 = más reciente
);

CREATE INDEX idx_addresses_person ON addresses (person_id, address_kind, sequence);

-- ----------------------------------------------------------------------------
-- 3. HISTORIAL DE EMPLEO (5 años - petitioner Pt2, beneficiary Pt4, I-130A Pt2/Pt3)
-- ----------------------------------------------------------------------------

CREATE TABLE employment_history (
    id                  SERIAL PRIMARY KEY,
    person_id           INTEGER      NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    employer_name         VARCHAR(200) NOT NULL,        -- o literal 'Unemployed'
    occupation            VARCHAR(150),
    street_number_name   VARCHAR(150),
    unit_type             VARCHAR(3),
    unit_number           VARCHAR(20),
    city_or_town          VARCHAR(100),
    state                 VARCHAR(2),
    zip_code              VARCHAR(10),
    province              VARCHAR(100),
    postal_code           VARCHAR(20),
    country               VARCHAR(100),
    date_from             DATE,
    date_to               DATE,                          -- NULL = actual
    is_outside_us          BOOLEAN      NOT NULL DEFAULT false, -- distingue I-130A Part 2 vs Part 3
    sequence               SMALLINT     NOT NULL
);

CREATE INDEX idx_employment_person ON employment_history (person_id, sequence);

-- ----------------------------------------------------------------------------
-- 4. INFORMACIÓN MARITAL (peticionario y beneficiario, cada uno hasta N cónyuges)
-- ----------------------------------------------------------------------------

CREATE TABLE marital_status (
    id                  SERIAL PRIMARY KEY,
    person_id           INTEGER      NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    times_married         SMALLINT,
    current_status         VARCHAR(20)  NOT NULL,        -- 'single'|'married'|'divorced'|'widowed'|'separated'|'annulled'
    date_of_current_marriage DATE,
    marriage_place_city    VARCHAR(100),
    marriage_place_state   VARCHAR(2),
    marriage_place_province VARCHAR(100),
    marriage_place_country VARCHAR(100)
);

-- Cónyuges (actual + previos) de una persona. El PDF solo imprime 2 filas
-- (Spouse 1, Spouse 2); si hay más, sequence > 2 se documenta en Part 9.
CREATE TABLE spouses (
    id                  SERIAL PRIMARY KEY,
    person_id           INTEGER      NOT NULL REFERENCES persons(id) ON DELETE CASCADE, -- de quién es cónyuge
    family_name         VARCHAR(100) NOT NULL,
    given_name           VARCHAR(100) NOT NULL,
    middle_name           VARCHAR(100),
    date_marriage_ended   DATE,                          -- NULL si es el cónyuge actual
    sequence               SMALLINT     NOT NULL          -- 1 = actual o más reciente
);

CREATE INDEX idx_spouses_person ON spouses (person_id, sequence);

-- ----------------------------------------------------------------------------
-- 5. PADRES (Part 2 del I-130, Part 1 del I-130A) - siempre exactamente 2
-- ----------------------------------------------------------------------------

CREATE TABLE parents (
    id                  SERIAL PRIMARY KEY,
    person_id           INTEGER      NOT NULL REFERENCES persons(id) ON DELETE CASCADE, -- hijo/a
    parent_number         SMALLINT     NOT NULL CHECK (parent_number IN (1,2)),
    family_name           VARCHAR(100),
    given_name             VARCHAR(100),
    middle_name             VARCHAR(100),
    date_of_birth           DATE,
    sex                     CHAR(1),
    country_of_birth        VARCHAR(100),
    city_of_residence       VARCHAR(100),
    country_of_residence    VARCHAR(100),
    UNIQUE (person_id, parent_number)
);

-- ----------------------------------------------------------------------------
-- 6. FAMILIA DEL BENEFICIARIO (Part 4, Item 25-43: hasta 5 "Person 1..5")
-- ----------------------------------------------------------------------------

CREATE TABLE beneficiary_family_members (
    id                  SERIAL PRIMARY KEY,
    beneficiary_id         INTEGER      NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    family_name             VARCHAR(100) NOT NULL,
    given_name               VARCHAR(100) NOT NULL,
    middle_name               VARCHAR(100),
    relationship               VARCHAR(30)  NOT NULL,     -- 'spouse'|'son'|'daughter'
    date_of_birth             DATE,
    country_of_birth          VARCHAR(100),
    sequence                   SMALLINT     NOT NULL       -- 1-5 imprimibles; 6+ -> Part 9
);

-- ----------------------------------------------------------------------------
-- 7. INFORMACIÓN BIOGRÁFICA (Part 3 - solo petitioner en I-130)
-- ----------------------------------------------------------------------------

CREATE TABLE biographic_info (
    person_id            INTEGER      PRIMARY KEY REFERENCES persons(id) ON DELETE CASCADE,
    ethnicity              VARCHAR(20),                    -- 'hispanic_latino'|'not_hispanic_latino'
    race                    VARCHAR(50)[],                  -- array: puede seleccionar varias
    height_feet             SMALLINT,
    height_inches           SMALLINT,
    weight_pounds           SMALLINT,
    eye_color                VARCHAR(20),
    hair_color               VARCHAR(20)
);

-- ----------------------------------------------------------------------------
-- 8. CIUDADANÍA / ESTATUS MIGRATORIO DEL PETICIONARIO (Part 2, Items 36-41)
-- ----------------------------------------------------------------------------

CREATE TABLE petitioner_immigration_status (
    person_id                    INTEGER      PRIMARY KEY REFERENCES persons(id) ON DELETE CASCADE,
    status_type                    VARCHAR(20)  NOT NULL,   -- 'us_citizen'|'lpr'
    citizenship_acquired_through    VARCHAR(20),              -- 'birth'|'naturalization'|'parents' (solo si us_citizen)
    has_naturalization_certificate  BOOLEAN,
    certificate_number             VARCHAR(30),
    certificate_place_of_issuance   VARCHAR(100),
    certificate_date_of_issuance    DATE,
    lpr_class_of_admission         VARCHAR(10),               -- solo si status_type = 'lpr'
    lpr_date_of_admission           DATE,
    lpr_place_of_admission_city     VARCHAR(100),
    lpr_place_of_admission_state    VARCHAR(2),
    lpr_gained_through_marriage      BOOLEAN
);

-- ----------------------------------------------------------------------------
-- 9. INFORMACIÓN DE ENTRADA Y VIAJE DEL BENEFICIARIO (Part 4, Items 45-56)
-- ----------------------------------------------------------------------------

CREATE TABLE beneficiary_entry_info (
    person_id                    INTEGER      PRIMARY KEY REFERENCES persons(id) ON DELETE CASCADE,
    ever_in_us                     BOOLEAN      NOT NULL,
    current_class_of_admission      VARCHAR(10),
    i94_number                      VARCHAR(20),
    date_of_arrival                 DATE,
    authorized_stay_expires         DATE,                     -- o literal 'D/S'
    authorized_stay_is_ds            BOOLEAN      NOT NULL DEFAULT false,
    passport_number                  VARCHAR(20),
    travel_document_number           VARCHAR(20),
    passport_country_of_issuance     VARCHAR(100),
    passport_expiration_date         DATE,
    ever_in_immigration_proceedings  BOOLEAN      NOT NULL DEFAULT false,
    proceedings_type                 VARCHAR(30),              -- 'removal'|'exclusion_deportation'|'rescission'|'other'
    proceedings_city                 VARCHAR(100),
    proceedings_state                VARCHAR(2),
    proceedings_date                 DATE,
    -- Ítem 61/62: dónde se procesará el caso
    adjustment_location_type          VARCHAR(20),             -- 'adjustment_of_status'|'consular_processing'
    adjustment_uscis_office           VARCHAR(100),
    consular_city                     VARCHAR(100),
    consular_state                    VARCHAR(2),
    consular_country                  VARCHAR(100)
);

-- Nombre y dirección en escritura nativa (Part 4, Items 57-58) - si no usa alfabeto romano
CREATE TABLE beneficiary_native_language_info (
    person_id            INTEGER      PRIMARY KEY REFERENCES persons(id) ON DELETE CASCADE,
    native_family_name     VARCHAR(150),
    native_given_name       VARCHAR(150),
    native_middle_name       VARCHAR(150),
    native_address           TEXT
);

-- ----------------------------------------------------------------------------
-- 10. PETICIONES PREVIAS Y PARIENTES RELACIONADOS (Part 5)
-- ----------------------------------------------------------------------------

CREATE TABLE prior_petitions_filed (
    id                  SERIAL PRIMARY KEY,
    case_id              INTEGER      NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    filed_for_family_name  VARCHAR(100),
    filed_for_given_name    VARCHAR(100),
    filed_for_middle_name    VARCHAR(100),
    filed_city               VARCHAR(100),
    filed_state               VARCHAR(2),
    date_filed                 DATE,
    result                      VARCHAR(30)                     -- 'approved'|'denied'|'withdrawn'
);

CREATE TABLE related_petitions (
    id                  SERIAL PRIMARY KEY,
    case_id              INTEGER      NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    relative_family_name   VARCHAR(100) NOT NULL,
    relative_given_name     VARCHAR(100) NOT NULL,
    relative_middle_name     VARCHAR(100),
    relationship               VARCHAR(30)  NOT NULL,
    sequence                    SMALLINT     NOT NULL           -- el PDF imprime hasta 2
);

-- ----------------------------------------------------------------------------
-- 11. INTÉRPRETE Y PREPARADOR (Part 6-8, y equivalentes en I-130A)
-- ----------------------------------------------------------------------------

CREATE TABLE case_interpreters (
    id                  SERIAL PRIMARY KEY,
    case_id              INTEGER      NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    person_id             INTEGER      REFERENCES persons(id),
    business_name           VARCHAR(150),
    language                 VARCHAR(50)  NOT NULL,
    mailing_address_id       INTEGER      REFERENCES addresses(id),
    daytime_phone             VARCHAR(20),
    mobile_phone               VARCHAR(20),
    email                       VARCHAR(150)
);

CREATE TABLE case_preparers (
    id                  SERIAL PRIMARY KEY,
    case_id              INTEGER      NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    person_id             INTEGER      REFERENCES persons(id),
    business_name           VARCHAR(150),
    is_attorney_or_accredited_rep BOOLEAN NOT NULL DEFAULT false,
    representation_extends_beyond_form BOOLEAN,                 -- Part 8, Item 7.b (I-130) / 7.b (I-130A)
    mailing_address_id       INTEGER      REFERENCES addresses(id),
    daytime_phone             VARCHAR(20),
    mobile_phone               VARCHAR(20),
    email                       VARCHAR(150),
    -- Datos del bloque "attorney or accredited representative" en la página 1
    volag_number               VARCHAR(20),
    attorney_state_bar_number    VARCHAR(20),
    attorney_uscis_online_account VARCHAR(20),
    g28_attached                  BOOLEAN      NOT NULL DEFAULT false
);

-- ----------------------------------------------------------------------------
-- 12. GENERACIÓN Y AUDITORÍA DE DOCUMENTOS
-- ----------------------------------------------------------------------------

CREATE TABLE generated_documents (
    id                  SERIAL PRIMARY KEY,
    case_id              INTEGER      NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    form_edition_id        INTEGER      NOT NULL REFERENCES form_editions(id),
    file_path                TEXT         NOT NULL,
    generated_at              TIMESTAMPTZ  NOT NULL DEFAULT now(),
    generated_by_user_id       INTEGER,                          -- FK a tabla de usuarios del preparador (fuera de este alcance)
    reviewed                   BOOLEAN      NOT NULL DEFAULT false,
    reviewed_at                 TIMESTAMPTZ,
    reviewed_by_user_id          INTEGER
);

-- Registro de cada inconsistencia que la IA detectó y cómo se resolvió.
-- Esto es tu "expediente para revisión" - trazabilidad legal de que un
-- humano vio y decidió sobre cada alerta antes del envío.
CREATE TABLE validation_findings (
    id                  SERIAL PRIMARY KEY,
    case_id              INTEGER      NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    severity              VARCHAR(10)  NOT NULL,               -- 'error'|'warning'|'info'
    category               VARCHAR(40)  NOT NULL,               -- 'date_inconsistency'|'address_gap'|'name_mismatch'...
    description             TEXT         NOT NULL,
    related_table            VARCHAR(60),                          -- para trazar a qué registro apunta
    related_id                INTEGER,
    status                    VARCHAR(20)  NOT NULL DEFAULT 'open', -- 'open'|'resolved'|'dismissed'
    resolved_by_user_id        INTEGER,
    resolved_at                 TIMESTAMPTZ,
    resolution_note              TEXT,
    created_at                    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- NOTA DE SEGURIDAD (no ejecutable, léase antes de ir a producción):
-- - a_number, ssn, passport_number, certificate_number son PII/PHI-equivalente.
--   Cifrar en reposo (pgcrypto o cifrado a nivel de aplicación) y en tránsito.
-- - Auditar todo acceso de lectura a `persons`, `beneficiary_entry_info` y
--   `biographic_info` con una tabla `access_log` (fuera de este alcance).
-- - Nunca loggear valores de estos campos en texto plano.
-- ============================================================================
