-- ============================================================
-- Pets' Life Care POS — Initial Database Schema
-- Run against Supabase Postgres (or any Postgres 14+)
-- ============================================================

-- ── Extensions ───────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS "pgcrypto";  -- gen_random_uuid()

-- ── Helper: auto-update updated_at on any row change ─────────
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- STAFF / USERS
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS staff (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id             UUID,                          -- nullable; reserved for multi-location
  name                  TEXT        NOT NULL,
  email                 TEXT        NOT NULL UNIQUE,
  password_hash         TEXT        NOT NULL,
  role                  TEXT        NOT NULL DEFAULT 'staff'
                          CHECK (role IN ('admin', 'staff')),
  -- Security questions (hashed answers stored, used for password reset)
  security_question_1   TEXT,
  security_answer_1_hash TEXT,
  security_question_2   TEXT,
  security_answer_2_hash TEXT,
  -- Sync metadata
  updated_by_device_id  TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at            TIMESTAMPTZ                    -- soft delete
);

DROP TRIGGER IF EXISTS trg_staff_updated_at ON staff;
CREATE TRIGGER trg_staff_updated_at
  BEFORE UPDATE ON staff
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS idx_staff_email    ON staff (email) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_staff_clinic   ON staff (clinic_id) WHERE deleted_at IS NULL;

-- ─────────────────────────────────────────────────────────────
-- PRODUCTS
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS products (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id             UUID,
  name                  TEXT        NOT NULL,
  category              TEXT        NOT NULL DEFAULT 'general',
                                    -- medicine | vaccine | food | accessory | service | general
  price                 NUMERIC(12,2) NOT NULL DEFAULT 0,
  cost_price            NUMERIC(12,2) NOT NULL DEFAULT 0,
  stock_qty             INTEGER     NOT NULL DEFAULT 0,
  expiry_date           DATE,
  applies_to            TEXT        NOT NULL DEFAULT 'both'
                          CHECK (applies_to IN ('clinic', 'store', 'both')),
  -- Sync metadata
  updated_by_device_id  TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at            TIMESTAMPTZ
);

DROP TRIGGER IF EXISTS trg_products_updated_at ON products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS idx_products_clinic  ON products (clinic_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_products_expiry  ON products (expiry_date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_products_stock   ON products (stock_qty) WHERE deleted_at IS NULL;

-- ─────────────────────────────────────────────────────────────
-- CLIENTS
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS clients (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id             UUID,
  name                  TEXT        NOT NULL,
  phone                 TEXT,
  notes                 TEXT,
  -- Sync metadata
  updated_by_device_id  TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at            TIMESTAMPTZ
);

DROP TRIGGER IF EXISTS trg_clients_updated_at ON clients;
CREATE TRIGGER trg_clients_updated_at
  BEFORE UPDATE ON clients
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS idx_clients_clinic ON clients (clinic_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_clients_phone  ON clients (phone) WHERE deleted_at IS NULL;

-- ─────────────────────────────────────────────────────────────
-- PETS  (linked to clients)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pets (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id             UUID,
  client_id             UUID        REFERENCES clients (id) ON DELETE SET NULL,
  name                  TEXT        NOT NULL,
  species               TEXT,
  breed                 TEXT,
  age                   TEXT,       -- stored as text to allow "2 years", "6 months"
  notes                 TEXT,
  -- Sync metadata
  updated_by_device_id  TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at            TIMESTAMPTZ
);

DROP TRIGGER IF EXISTS trg_pets_updated_at ON pets;
CREATE TRIGGER trg_pets_updated_at
  BEFORE UPDATE ON pets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS idx_pets_client  ON pets (client_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_pets_clinic  ON pets (clinic_id) WHERE deleted_at IS NULL;

-- ─────────────────────────────────────────────────────────────
-- SALES
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sales (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id             UUID,
  -- Optional patient / owner info (may not always be a registered client)
  owner_name            TEXT,
  patient_name          TEXT,
  patient_number        TEXT,       -- arbitrary ID / pet number
  client_id             UUID        REFERENCES clients (id) ON DELETE SET NULL,
  -- Financials
  subtotal              NUMERIC(12,2) NOT NULL DEFAULT 0,
  discount              NUMERIC(12,2) NOT NULL DEFAULT 0,
  delivery_charge       NUMERIC(12,2) NOT NULL DEFAULT 0,
  extra_charges         NUMERIC(12,2) NOT NULL DEFAULT 0,
  total                 NUMERIC(12,2) NOT NULL DEFAULT 0,
  amount_paid           NUMERIC(12,2) NOT NULL DEFAULT 0,
  amount_outstanding    NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_method        TEXT        NOT NULL DEFAULT 'cash'
                          CHECK (payment_method IN ('cash', 'card', 'online', 'split')),
  -- Split payment breakdown (JSON when method = split)
  split_details         JSONB,
  status                TEXT        NOT NULL DEFAULT 'paid'
                          CHECK (status IN ('paid', 'partial', 'unpaid')),
  -- Who processed the sale
  staff_id              UUID        REFERENCES staff (id) ON DELETE SET NULL,
  staff_name_snapshot   TEXT,       -- denormalised so history survives staff deletion
  -- Sync metadata
  updated_by_device_id  TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at            TIMESTAMPTZ
);

DROP TRIGGER IF EXISTS trg_sales_updated_at ON sales;
CREATE TRIGGER trg_sales_updated_at
  BEFORE UPDATE ON sales
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS idx_sales_clinic    ON sales (clinic_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_sales_status    ON sales (status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_sales_client    ON sales (client_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_sales_created   ON sales (created_at DESC) WHERE deleted_at IS NULL;

-- ─────────────────────────────────────────────────────────────
-- SALE ITEMS  (line items — immutable after sale is created)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sale_items (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id               UUID        NOT NULL REFERENCES sales (id) ON DELETE CASCADE,
  product_id            UUID        REFERENCES products (id) ON DELETE SET NULL,
  product_name_snapshot TEXT        NOT NULL,  -- price / name at time of sale
  quantity              INTEGER     NOT NULL DEFAULT 1,
  unit_price            NUMERIC(12,2) NOT NULL DEFAULT 0,
  line_total            NUMERIC(12,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sale_items_sale    ON sale_items (sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items (product_id);

-- ─────────────────────────────────────────────────────────────
-- PRESCRIPTIONS
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS prescriptions (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id             UUID,
  client_id             UUID        REFERENCES clients (id) ON DELETE SET NULL,
  patient_info          JSONB,      -- { name, species, breed, age, weight, ... }
  service               TEXT,
  doctor_name           TEXT,
  medications           JSONB,      -- [{ name, dosage, frequency, duration }, ...]
  document_ref          TEXT,       -- filename / URL of generated PDF
  -- Sync metadata
  updated_by_device_id  TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at            TIMESTAMPTZ
);

DROP TRIGGER IF EXISTS trg_prescriptions_updated_at ON prescriptions;
CREATE TRIGGER trg_prescriptions_updated_at
  BEFORE UPDATE ON prescriptions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS idx_rx_clinic  ON prescriptions (clinic_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_rx_client  ON prescriptions (client_id) WHERE deleted_at IS NULL;

-- ─────────────────────────────────────────────────────────────
-- WHATSAPP TEMPLATES
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS whatsapp_templates (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id             UUID,
  name                  TEXT        NOT NULL,
  body                  TEXT        NOT NULL,
  type                  TEXT        NOT NULL DEFAULT 'custom'
                          CHECK (type IN (
                            'appointment_reminder', 'vaccination', 'follow_up',
                            'payment_reminder', 'thank_you', 'offer', 'custom'
                          )),
  -- Sync metadata
  updated_by_device_id  TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at            TIMESTAMPTZ
);

DROP TRIGGER IF EXISTS trg_wa_templates_updated_at ON whatsapp_templates;
CREATE TRIGGER trg_wa_templates_updated_at
  BEFORE UPDATE ON whatsapp_templates
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS idx_wa_clinic ON whatsapp_templates (clinic_id) WHERE deleted_at IS NULL;

-- ─────────────────────────────────────────────────────────────
-- STOCK HISTORY
-- Append-only ledger. Stock qty on products is the SUM of all deltas.
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS stock_history (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id             UUID,
  product_id            UUID        NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  change_type           TEXT        NOT NULL
                          CHECK (change_type IN ('restock', 'sale', 'adjustment', 'initial')),
  quantity_delta        INTEGER     NOT NULL,  -- positive = added, negative = removed
  notes                 TEXT,
  staff_id              UUID        REFERENCES staff (id) ON DELETE SET NULL,
  staff_name_snapshot   TEXT,
  -- Sync metadata (no updated_at — this table is append-only)
  updated_by_device_id  TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sh_product ON stock_history (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sh_clinic  ON stock_history (clinic_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────
-- SYNC QUEUE
-- Per-device log of pending changes. The backend also maintains this
-- to track what each device has seen (for pull queries).
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sync_log (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id             TEXT        NOT NULL,
  entity_type           TEXT        NOT NULL,
                                    -- products | sales | sale_items | clients | pets |
                                    -- prescriptions | whatsapp_templates | stock_history
  entity_id             UUID        NOT NULL,
  operation             TEXT        NOT NULL CHECK (operation IN ('create', 'update', 'delete')),
  payload               JSONB       NOT NULL,
  status                TEXT        NOT NULL DEFAULT 'synced'
                          CHECK (status IN ('pending', 'synced', 'failed')),
  conflict_resolved     BOOLEAN     NOT NULL DEFAULT FALSE,
  error_text            TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  synced_at             TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sync_device   ON sync_log (device_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_entity   ON sync_log (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_sync_status   ON sync_log (status) WHERE status = 'pending';

-- ─────────────────────────────────────────────────────────────
-- SEED: default admin account
-- Password: admin123  (user MUST change this on first login)
-- Hash generated with bcrypt rounds=12
-- ─────────────────────────────────────────────────────────────
INSERT INTO staff (name, email, password_hash, role)
VALUES (
  'Admin',
  'admin@petslifecare.local',
  '$2a$12$u9Hh1XdpX0lTPM.OeINS/eJc3ul43W20h0R12IctMXnG/qJUyrR3u',
  'admin'
)
ON CONFLICT (email) DO NOTHING;

-- ─────────────────────────────────────────────────────────────
-- Done.
-- ─────────────────────────────────────────────────────────────
