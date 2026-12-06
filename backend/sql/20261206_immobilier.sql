-- Gestion immobilière (Al Bouraq Construction) : biens, lots, locataires, baux,
-- échéances (factures de location), encaissements (reçus), relances.
-- + journal d'activité (app.activity_events) lu par l'application mobile du patron.
-- À exécuter une fois sur la base partagée.

BEGIN;

-- ── Biens (immeuble, cité, villa, magasin, terrain) ─────────────────────────
CREATE TABLE IF NOT EXISTS app.immo_properties (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  type        text NOT NULL DEFAULT 'IMMEUBLE'
              CHECK (type IN ('IMMEUBLE','CITE','VILLA','MAGASIN','TERRAIN','AUTRE')),
  address     text,
  city        text DEFAULT 'Dakar',
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);

-- ── Lots (appartement, studio, local…) ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS app.immo_units (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id   uuid NOT NULL REFERENCES app.immo_properties(id),
  reference     text NOT NULL,                       -- « A2 », « Lot 3 »
  type          text NOT NULL DEFAULT 'APPARTEMENT'
                CHECK (type IN ('STUDIO','APPARTEMENT','VILLA','MAISON','LOCAL','BUREAU','MAGASIN','CHAMBRE','AUTRE')),
  rooms         integer CHECK (rooms IS NULL OR rooms >= 0),
  surface       numeric(8,2),
  floor         text,
  rent_ref      numeric(12,2) NOT NULL DEFAULT 0,    -- loyer de référence
  charges_ref   numeric(12,2) NOT NULL DEFAULT 0,
  status        text NOT NULL DEFAULT 'LIBRE' CHECK (status IN ('LIBRE','OCCUPE','TRAVAUX','RESERVE')),
  status_note   text,                                -- « Peinture, fin 15 déc. »
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);
CREATE INDEX IF NOT EXISTS idx_immo_units_property ON app.immo_units (property_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_immo_units_ref ON app.immo_units (property_id, lower(reference)) WHERE deleted_at IS NULL;

-- ── Locataires ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS app.immo_tenants (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name          text NOT NULL,
  phone              text NOT NULL,                  -- numéro WhatsApp (factures, reçus, relances)
  phone2             text,
  email              text,
  id_type            text DEFAULT 'CNI' CHECK (id_type IN ('CNI','PASSEPORT','CARTE_CONSULAIRE','AUTRE')),
  id_number          text,
  id_doc_url         text,
  address            text,
  profession         text,
  employer           text,
  guarantor_name     text,
  guarantor_phone    text,
  emergency_contact  text,
  whatsapp_opt_in    boolean NOT NULL DEFAULT true,  -- false : aucun envoi automatique
  notes              text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz
);

-- ── Baux ────────────────────────────────────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS app.immo_lease_seq START 1;

CREATE TABLE IF NOT EXISTS app.immo_leases (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference            text NOT NULL UNIQUE
                       DEFAULT ('BAIL-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('app.immo_lease_seq')::text, 4, '0')),
  unit_id              uuid NOT NULL REFERENCES app.immo_units(id),
  tenant_id            uuid NOT NULL REFERENCES app.immo_tenants(id),
  lease_type           text NOT NULL DEFAULT 'HABITATION' CHECK (lease_type IN ('HABITATION','COMMERCIAL','MEUBLE')),
  start_date           date NOT NULL,
  duration_months      integer NOT NULL DEFAULT 6 CHECK (duration_months BETWEEN 1 AND 120),
  end_date             date NOT NULL,                -- fin de la période en cours (prolongée si tacite)
  tacit_renewal        boolean NOT NULL DEFAULT true,
  frequency            text NOT NULL DEFAULT 'MENSUEL' CHECK (frequency IN ('MENSUEL','TRIMESTRIEL')),
  payment_day          integer NOT NULL CHECK (payment_day BETWEEN 1 AND 28),
  rent_amount          numeric(12,2) NOT NULL CHECK (rent_amount >= 0),
  charges_amount       numeric(12,2) NOT NULL DEFAULT 0 CHECK (charges_amount >= 0),
  vat_rate             numeric(5,2)  NOT NULL DEFAULT 0 CHECK (vat_rate >= 0 AND vat_rate <= 100),
  deposit_months       numeric(4,1)  NOT NULL DEFAULT 2,
  deposit_amount       numeric(12,2) NOT NULL DEFAULT 0,
  deposit_returned_at  date,
  deposit_retained     numeric(12,2),
  agency_fees          numeric(12,2) NOT NULL DEFAULT 0,
  max_occupants        integer,
  notice_months        integer NOT NULL DEFAULT 3,
  clauses              jsonb NOT NULL DEFAULT '[]'::jsonb,
  status               text NOT NULL DEFAULT 'ACTIF'
                       CHECK (status IN ('BROUILLON','ACTIF','PREAVIS','EN_PAUSE','RESILIE','TERMINE')),
  notice_date          date,
  exit_date            date,
  exit_reason          text,
  signed_doc_url       text,
  notes                text,
  created_by           uuid REFERENCES app.users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_immo_leases_unit   ON app.immo_leases (unit_id);
CREATE INDEX IF NOT EXISTS idx_immo_leases_tenant ON app.immo_leases (tenant_id);
-- Un seul bail en cours par lot
CREATE UNIQUE INDEX IF NOT EXISTS uq_immo_leases_unit_active
  ON app.immo_leases (unit_id) WHERE status IN ('BROUILLON','ACTIF','PREAVIS','EN_PAUSE');

-- ── Échéances = factures de location ────────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS app.immo_invoice_seq START 1;

CREATE TABLE IF NOT EXISTS app.immo_installments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_id            uuid NOT NULL REFERENCES app.immo_leases(id) ON DELETE CASCADE,
  seq                 integer NOT NULL,              -- 1, 2, 3…
  label               text NOT NULL,                 -- « Loyer décembre 2026 »
  period_start        date NOT NULL,
  period_end          date NOT NULL,
  due_date            date NOT NULL,
  rent                numeric(12,2) NOT NULL DEFAULT 0,
  charges             numeric(12,2) NOT NULL DEFAULT 0,
  vat                 numeric(12,2) NOT NULL DEFAULT 0,
  deposit             numeric(12,2) NOT NULL DEFAULT 0,   -- caution (1re échéance)
  agency_fees         numeric(12,2) NOT NULL DEFAULT 0,   -- frais d'agence (1re échéance)
  other_fees          numeric(12,2) NOT NULL DEFAULT 0,
  penalties           numeric(12,2) NOT NULL DEFAULT 0,
  amount_due          numeric(12,2) NOT NULL,
  amount_paid         numeric(12,2) NOT NULL DEFAULT 0,
  status              text NOT NULL DEFAULT 'A_VENIR'
                      CHECK (status IN ('A_VENIR','EMISE','PARTIELLE','PAYEE','EN_RETARD','ANNULEE')),
  invoice_number      text UNIQUE,                   -- FL-2026-0148, attribué à l'émission
  issued_at           timestamptz,
  invoice_sent_at     timestamptz,                   -- envoyée sur WhatsApp
  invoice_send_error  text,
  invoice_send_attempts integer NOT NULL DEFAULT 0,
  paid_at             timestamptz,
  notes               text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lease_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_immo_inst_due    ON app.immo_installments (due_date);
CREATE INDEX IF NOT EXISTS idx_immo_inst_status ON app.immo_installments (status);

-- ── Encaissements = reçus (un paiement peut solder plusieurs échéances) ─────
CREATE SEQUENCE IF NOT EXISTS app.immo_receipt_seq START 1;

CREATE TABLE IF NOT EXISTS app.immo_payments (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number          text NOT NULL UNIQUE
                          DEFAULT ('RL-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('app.immo_receipt_seq')::text, 4, '0')),
  lease_id                uuid NOT NULL REFERENCES app.immo_leases(id),
  amount                  numeric(12,2) NOT NULL CHECK (amount > 0),
  method                  text NOT NULL CHECK (method IN ('CASH','WAVE','ORANGE_MONEY','FREE_MONEY','TRANSFER','CHEQUE','AUTRE')),
  reference               text,
  paid_at                 timestamptz NOT NULL DEFAULT now(),
  notes                   text,                      -- observations imprimées sur le reçu
  receipt_sent_at         timestamptz,
  receipt_send_error      text,
  receipt_send_attempts   integer NOT NULL DEFAULT 0,
  created_by              uuid REFERENCES app.users(id) ON DELETE SET NULL,
  created_at              timestamptz NOT NULL DEFAULT now(),
  cancelled_at            timestamptz,
  cancel_reason           text,
  cancelled_by            uuid REFERENCES app.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_immo_pay_lease ON app.immo_payments (lease_id);
CREATE INDEX IF NOT EXISTS idx_immo_pay_date  ON app.immo_payments (paid_at);

CREATE TABLE IF NOT EXISTS app.immo_payment_allocations (
  payment_id      uuid NOT NULL REFERENCES app.immo_payments(id) ON DELETE CASCADE,
  installment_id  uuid NOT NULL REFERENCES app.immo_installments(id),
  amount          numeric(12,2) NOT NULL CHECK (amount > 0),
  PRIMARY KEY (payment_id, installment_id)
);
CREATE INDEX IF NOT EXISTS idx_immo_alloc_inst ON app.immo_payment_allocations (installment_id);

-- ── Relances ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS app.immo_reminders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  installment_id  uuid NOT NULL REFERENCES app.immo_installments(id) ON DELETE CASCADE,
  channel         text NOT NULL DEFAULT 'WHATSAPP',
  kind            text NOT NULL DEFAULT 'MANUELLE' CHECK (kind IN ('MANUELLE','AUTO')),
  level           integer,                         -- jours de retard au moment d'une relance AUTO
  message         text NOT NULL,
  status          text NOT NULL CHECK (status IN ('sent','failed')),
  error           text,
  created_by      uuid REFERENCES app.users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_immo_rem_inst ON app.immo_reminders (installment_id);

-- ── Journal d'activité (toutes sociétés) : fil de l'application mobile ──────
CREATE TABLE IF NOT EXISTS app.activity_events (
  id           bigserial PRIMARY KEY,
  company      text NOT NULL DEFAULT 'realtech' CHECK (company IN ('realtech','albouraq')),
  type         text NOT NULL,                 -- 'immo.payment', 'order.created', 'invoice.issued'…
  title        text NOT NULL,
  body         text,
  amount       numeric(14,2),
  entity_type  text,
  entity_id    text,
  actor        text,
  metadata     jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_created ON app.activity_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_company ON app.activity_events (company, created_at DESC);

-- ── Paramètres par défaut ───────────────────────────────────────────────────
INSERT INTO app.settings (key, value, updated_at) VALUES
  ('immo_company', '{
     "name": "AL BOURAQ CONSTRUCTION",
     "slogan": "Votre projet, notre expertise",
     "activities": "Construction • BTP • Immobilier • Courtage • Gestion immobilière",
     "address": "Bambilor, Comico 5, Loger 297G · Dakar",
     "phones": "+221 76 901 96 16 · +221 33 804 83 00",
     "email": "",
     "ninea": "",
     "lessor_name": "",
     "lessor_id_number": "",
     "lessor_address": "Comico 5, Bambilor",
     "signatory": ""
   }'::jsonb, now()),
  ('immo_automation', '{
     "auto_invoice": true,
     "invoice_mode": "month_end",
     "invoice_days_before": 5,
     "auto_receipt": true,
     "auto_reminders": false,
     "reminder_days": [3, 10, 20],
     "send_hour": 9
   }'::jsonb, now())
ON CONFLICT (key) DO NOTHING;

COMMIT;
