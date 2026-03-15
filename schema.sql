-- ══════════════════════════════════════════════════════════════════
-- iRunGas Supplier Onboarding — Supabase Schema
-- Run in: Supabase Dashboard → SQL Editor → New Query → Run
-- ══════════════════════════════════════════════════════════════════

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ── TABLE: supplier_applications ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.supplier_applications (
  id                    UUID         PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Step 1: Business info
  first_name            TEXT         NOT NULL  CHECK (length(trim(first_name))     BETWEEN 1 AND 60),
  last_name             TEXT         NOT NULL  CHECK (length(trim(last_name))      BETWEEN 1 AND 60),
  business_name         TEXT         NOT NULL  CHECK (length(trim(business_name))  BETWEEN 2 AND 120),
  email                 TEXT         NOT NULL  CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$'),
  phone                 TEXT         NOT NULL  CHECK (length(phone) BETWEEN 7 AND 20),
  lga                   TEXT         NOT NULL,
  address               TEXT         NOT NULL  CHECK (length(trim(address)) BETWEEN 5 AND 200),
  years_in_business     TEXT,

  -- Step 2: Compliance
  nmdpra_number         TEXT         NOT NULL  CHECK (length(trim(nmdpra_number)) BETWEEN 4 AND 40),
  nmdpra_expiry         DATE,
  dpr_number            TEXT,
  cac_number            TEXT         NOT NULL  CHECK (length(trim(cac_number)) BETWEEN 2 AND 30),
  tin_number            TEXT,
  cert_fire_safety      BOOLEAN      DEFAULT FALSE,
  cert_env              BOOLEAN      DEFAULT FALSE,
  cert_weighing         BOOLEAN      DEFAULT FALSE,
  cert_trained_staff    BOOLEAN      DEFAULT FALSE,

  -- Step 3: Operations
  monthly_volume        TEXT,
  delivery_radius_km    TEXT,
  delivery_vehicles     TEXT,
  daily_order_capacity  TEXT,
  opens_at              TIME,
  closes_at             TIME,
  stock_3kg             BOOLEAN      DEFAULT FALSE,
  stock_5kg             BOOLEAN      DEFAULT FALSE,
  stock_12_5kg          BOOLEAN      DEFAULT FALSE,
  stock_25kg            BOOLEAN      DEFAULT FALSE,
  stock_50kg            BOOLEAN      DEFAULT FALSE,
  day_mon               BOOLEAN      DEFAULT TRUE,
  day_tue               BOOLEAN      DEFAULT TRUE,
  day_wed               BOOLEAN      DEFAULT TRUE,
  day_thu               BOOLEAN      DEFAULT TRUE,
  day_fri               BOOLEAN      DEFAULT TRUE,
  day_sat               BOOLEAN      DEFAULT TRUE,
  day_sun               BOOLEAN      DEFAULT FALSE,

  -- Step 4: Bank details
  bank_name             TEXT,
  bank_account_name     TEXT,
  bank_account_number   TEXT         CHECK (bank_account_number IS NULL OR bank_account_number ~ '^[0-9]{10}$'),
  bvn_last4             TEXT         CHECK (bvn_last4 IS NULL OR bvn_last4 ~ '^[0-9]{4}$'),

  -- Document uploads (metadata; actual files go to Supabase Storage)
  photo_portrait_name     TEXT,
  photo_portrait_mime     TEXT,
  photo_portrait_provided BOOLEAN      DEFAULT FALSE,
  photo_nmdpra_name       TEXT,
  photo_nmdpra_mime       TEXT,
  photo_nmdpra_provided   BOOLEAN      DEFAULT FALSE,
  photo_cac_name          TEXT,
  photo_cac_mime          TEXT,
  photo_cac_provided      BOOLEAN      DEFAULT FALSE,

  -- Admin / meta
  status                TEXT         NOT NULL  DEFAULT 'pending'
                                     CHECK (status IN ('pending','approved','rejected')),
  admin_note            TEXT         DEFAULT '',
  agreed_terms          BOOLEAN      NOT NULL  DEFAULT FALSE,
  source                TEXT         NOT NULL  DEFAULT 'onboarding_wizard',
  reviewed_at           TIMESTAMPTZ,
  created_at            TIMESTAMPTZ  NOT NULL  DEFAULT NOW(),
  updated_at            TIMESTAMPTZ  NOT NULL  DEFAULT NOW(),

  CONSTRAINT uq_supplier_email UNIQUE (email)
);

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_supplier_updated_at
  BEFORE UPDATE ON public.supplier_applications
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── INDEXES ──────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_sa_email   ON public.supplier_applications (email);
CREATE INDEX IF NOT EXISTS idx_sa_status  ON public.supplier_applications (status);
CREATE INDEX IF NOT EXISTS idx_sa_lga     ON public.supplier_applications (lga);
CREATE INDEX IF NOT EXISTS idx_sa_created ON public.supplier_applications (created_at DESC);

-- ── ROW LEVEL SECURITY ───────────────────────────────────────────────
ALTER TABLE public.supplier_applications ENABLE ROW LEVEL SECURITY;

-- Public: INSERT only (onboarding wizard)
CREATE POLICY "public_insert" ON public.supplier_applications
  FOR INSERT TO anon WITH CHECK (true);

-- Authenticated admins: full read + update (approve/reject)
CREATE POLICY "admin_select" ON public.supplier_applications
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "admin_update" ON public.supplier_applications
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Block anonymous reads (privacy protection)

-- ── ANALYTICS VIEWS ──────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.supplier_pipeline AS
SELECT
  status,
  COUNT(*)                              AS count,
  COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days') AS last_7_days
FROM public.supplier_applications
GROUP BY status;

CREATE OR REPLACE VIEW public.suppliers_by_lga AS
SELECT lga, COUNT(*) AS applications, COUNT(*) FILTER (WHERE status='approved') AS approved
FROM public.supplier_applications
GROUP BY lga ORDER BY applications DESC;

CREATE OR REPLACE VIEW public.daily_applications AS
SELECT
  DATE(created_at AT TIME ZONE 'Africa/Lagos') AS day,
  COUNT(*) AS applications,
  COUNT(*) FILTER (WHERE status='approved') AS approved
FROM public.supplier_applications
GROUP BY 1 ORDER BY 1 DESC;

-- ── VERIFY ───────────────────────────────────────────────────────────
-- SELECT * FROM public.supplier_pipeline;
-- SELECT * FROM public.suppliers_by_lga;
-- SELECT * FROM public.daily_applications;
-- SELECT id, first_name, last_name, business_name, lga, status, created_at FROM public.supplier_applications;
