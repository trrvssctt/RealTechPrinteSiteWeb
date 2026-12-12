-- Application des employés, phase 4 : dépenses avec reçu et caisse des employés.
--   • Dépenses : photo du reçu (ou raison de son absence), payée avec la caisse ou
--     l'argent de l'employé, commande liée, motif de refus, retenue sur salaire,
--     remboursement de l'employé.
--   • Remises d'espèces : l'employé remet au patron l'argent encaissé (S11, S12).
--   • Retenue sur salaire d'une dépense refusée : une ligne hr_advances de type RETENUE.
-- Prérequis : 20260408_alter_depenses_add_statut.sql, 20261208_rh.sql.
-- À exécuter une fois sur la base partagée.

BEGIN;

ALTER TABLE app.depenses
  ADD COLUMN IF NOT EXISTS justification     text,
  ADD COLUMN IF NOT EXISTS receipt_url       text,
  ADD COLUMN IF NOT EXISTS receipt_source    text CHECK (receipt_source IN ('camera', 'galerie', 'lien')),
  ADD COLUMN IF NOT EXISTS no_receipt_reason text,
  ADD COLUMN IF NOT EXISTS paid_with         text NOT NULL DEFAULT 'caisse' CHECK (paid_with IN ('caisse', 'perso')),
  ADD COLUMN IF NOT EXISTS order_id          uuid REFERENCES app.orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reject_code       text,
  ADD COLUMN IF NOT EXISTS retenue_id        uuid,                 -- hr_advances créée pour la retenue sur salaire
  ADD COLUMN IF NOT EXISTS reimbursed_at     timestamptz,          -- payée avec son argent : remboursée par le patron
  ADD COLUMN IF NOT EXISTS reimbursed_by     uuid REFERENCES app.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source            text NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'app'));

-- Retenue sur salaire (dépense refusée payée avec la caisse) : retenue en une fois sur la paie
ALTER TABLE app.hr_advances DROP CONSTRAINT IF EXISTS hr_advances_kind_check;
ALTER TABLE app.hr_advances ADD CONSTRAINT hr_advances_kind_check CHECK (kind IN ('AVANCE', 'PRET', 'RETENUE'));

-- Remises d'espèces de l'employé au patron
CREATE TABLE IF NOT EXISTS app.cash_handovers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,   -- l'employé qui remet
  amount        numeric(12,0) NOT NULL CHECK (amount > 0),
  expected      numeric(12,0),                                              -- reste à remettre au moment de la remise
  note          text,
  confirmed_by  uuid REFERENCES app.users(id) ON DELETE SET NULL,           -- le patron qui a compté
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cash_handovers_user ON app.cash_handovers (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_created_by ON app.payments (created_by, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_created_by ON app.orders (created_by, placed_at);

-- La caisse des employés se compte à partir d'aujourd'hui : l'argent encaissé avant n'est pas réclamé
INSERT INTO app.settings (key, value, description, updated_at)
VALUES ('cash_tracking', jsonb_build_object('since', now()), 'Caisse des employés : date de début du suivi des espèces', now())
ON CONFLICT (key) DO NOTHING;

COMMIT;
