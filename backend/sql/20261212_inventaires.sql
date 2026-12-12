-- ─────────────────────────────────────────────────────────────────────────────
-- Inventaires faits par les employés (application des employés)
-- Date : 2026-12-12
--
-- Un inventaire porte sur tout le stock, une catégorie ou des produits choisis.
-- Chaque ligne garde le stock attendu au moment du comptage et la quantité comptée.
-- À la fin : les petits écarts sont corrigés tout de suite (mouvement « inventaire »),
-- les écarts importants (plus de 5 unités ou plus de 100 000 F au prix de vente)
-- attendent la validation du patron (app.staff_requests, kind = 'inventory').
-- Prérequis : 20261211_demandes_employes.sql. Idempotente.
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

CREATE TABLE IF NOT EXISTS app.inventories (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label         text NOT NULL,
  scope         jsonb NOT NULL DEFAULT '{}'::jsonb,   -- { type: all|category|products, category_id?, product_ids? }
  status        text NOT NULL DEFAULT 'EN_COURS' CHECK (status IN ('EN_COURS', 'TERMINE', 'ANNULE')),
  started_by    uuid REFERENCES app.users(id) ON DELETE SET NULL,
  started_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz
);
CREATE INDEX IF NOT EXISTS inventories_status_idx ON app.inventories (status, started_at DESC);

CREATE TABLE IF NOT EXISTS app.inventory_lines (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id  uuid NOT NULL REFERENCES app.inventories(id) ON DELETE CASCADE,
  product_id    uuid NOT NULL REFERENCES app.products(id) ON DELETE CASCADE,
  expected      int,                 -- stock de l'application au moment du comptage
  counted       int CHECK (counted IS NULL OR counted >= 0),
  counted_at    timestamptz,
  reason        text,                -- motif de l'écart (casse, perte, vol…)
  -- A_COMPTER → CONFORME | APPLIQUE (petit écart) | EN_ATTENTE (patron) → APPLIQUE | REFUSE
  status        text NOT NULL DEFAULT 'A_COMPTER' CHECK (status IN ('A_COMPTER', 'CONFORME', 'APPLIQUE', 'EN_ATTENTE', 'REFUSE')),
  unit_price    numeric(12,2),       -- prix de vente au comptage (valeur de l'écart)
  movement_id   uuid REFERENCES app.stock_mouvement(id) ON DELETE SET NULL,
  UNIQUE (inventory_id, product_id)
);
CREATE INDEX IF NOT EXISTS inventory_lines_inventory_idx ON app.inventory_lines (inventory_id);

COMMIT;
