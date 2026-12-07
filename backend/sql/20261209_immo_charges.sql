-- ─────────────────────────────────────────────────────────────────────────────
-- Al Bouraq : factures d'eau et d'électricité réparties par personne
-- La facture globale d'un compteur (SDE, Senelec…) est divisée par le nombre de
-- personnes ; chaque logement paie sa part et reçoit sa propre facture (PDF).
-- À exécuter après 20261206_immobilier.sql
-- ─────────────────────────────────────────────────────────────────────────────

-- Nombre de personnes vivant dans le logement (repris d'une facture à l'autre)
ALTER TABLE app.immo_leases ADD COLUMN IF NOT EXISTS occupants integer
  CHECK (occupants IS NULL OR (occupants >= 0 AND occupants <= 100));

-- Numérotation séparée : FE-2026-0001 (eau), FC-2026-0001 (électricité)
CREATE SEQUENCE IF NOT EXISTS app.immo_charge_eau_seq START 1;
CREATE SEQUENCE IF NOT EXISTS app.immo_charge_elec_seq START 1;

-- Facture globale du compteur
CREATE TABLE IF NOT EXISTS app.immo_charge_bills (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id    uuid NOT NULL REFERENCES app.immo_properties(id),
  kind           text NOT NULL CHECK (kind IN ('EAU','ELECTRICITE')),
  label          text NOT NULL,                       -- « Eau novembre 2026 »
  period_start   date NOT NULL,
  period_end     date NOT NULL,
  provider_ref   text,                                -- n° de la facture SDE / Senelec
  total_amount   numeric(12,2) NOT NULL CHECK (total_amount > 0),
  other_persons  integer NOT NULL DEFAULT 0 CHECK (other_persons >= 0), -- personnes non facturées (gardien, propriétaire…)
  persons_total  integer NOT NULL CHECK (persons_total > 0),
  per_person     numeric(12,2) NOT NULL,
  due_date       date NOT NULL,
  notes          text,
  status         text NOT NULL DEFAULT 'EMISE' CHECK (status IN ('EMISE','ANNULEE')),
  cancel_reason  text,
  created_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);
CREATE INDEX IF NOT EXISTS idx_immo_charge_bills_property ON app.immo_charge_bills (property_id, period_start DESC);

-- Part de chaque logement = une facture au locataire
CREATE TABLE IF NOT EXISTS app.immo_charge_shares (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id         uuid NOT NULL REFERENCES app.immo_charge_bills(id) ON DELETE CASCADE,
  lease_id        uuid NOT NULL REFERENCES app.immo_leases(id),
  persons         integer NOT NULL CHECK (persons > 0),
  amount          numeric(12,2) NOT NULL CHECK (amount >= 0),
  invoice_number  text NOT NULL UNIQUE,               -- FE-2026-0001 (eau), FC-2026-0001 (électricité)
  status          text NOT NULL DEFAULT 'EMISE' CHECK (status IN ('EMISE','PAYEE','ANNULEE')),
  paid_at         date,
  paid_method     text,
  paid_by         uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bill_id, lease_id)
);
CREATE INDEX IF NOT EXISTS idx_immo_charge_shares_lease ON app.immo_charge_shares (lease_id);
