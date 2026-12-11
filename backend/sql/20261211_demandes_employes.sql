-- ─────────────────────────────────────────────────────────────────────────────
-- Demandes des employés soumises au patron (application des employés)
-- Date : 2026-12-11
--
-- Un employé ne fait pas certaines actions lui-même : il les demande.
--   order_cancel   : annuler une vente (entity_id = app.orders.id)
--   product_delete : supprimer un produit (entity_id = app.products.id)
--   inventory      : appliquer un écart d'inventaire important (entity_id = inventaire)
-- Le patron accepte (l'action est alors exécutée) ou refuse avec un motif.
-- Idempotente : peut être relancée sans effet de bord.
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

CREATE TABLE IF NOT EXISTS app.staff_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind           text NOT NULL CHECK (kind IN ('order_cancel', 'product_delete', 'inventory')),
  entity_id      uuid NOT NULL,
  reason_code    text,
  reason         text,
  payload        jsonb NOT NULL DEFAULT '{}'::jsonb,
  status         text NOT NULL DEFAULT 'EN_ATTENTE' CHECK (status IN ('EN_ATTENTE', 'VALIDEE', 'REFUSEE', 'ANNULEE')),
  requested_by   uuid REFERENCES app.users(id) ON DELETE SET NULL,
  decided_by     uuid REFERENCES app.users(id) ON DELETE SET NULL,
  decided_at     timestamptz,
  decision_note  text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
-- Une seule demande en attente par élément
CREATE UNIQUE INDEX IF NOT EXISTS staff_requests_pending_uq ON app.staff_requests (kind, entity_id) WHERE status = 'EN_ATTENTE';
CREATE INDEX IF NOT EXISTS staff_requests_status_idx ON app.staff_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS staff_requests_requested_by_idx ON app.staff_requests (requested_by, created_at DESC);

COMMIT;
