-- ─────────────────────────────────────────────────────────────────────────────
-- Achats, fournisseurs et traçabilité du stock (lots)
-- Date : 2026-12-10
--
-- Chaque entrée de stock vient désormais d'une réception fournisseur (ou, une
-- seule fois par produit, d'un inventaire d'ouverture). Chaque réception crée
-- un lot ; chaque sortie consomme les lots les plus anciens d'abord.
-- Idempotente : peut être relancée sans effet de bord.
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

-- ── Fournisseurs ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS app.suppliers (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text NOT NULL,
  kind           text NOT NULL DEFAULT 'LOCAL' CHECK (kind IN ('LOCAL', 'IMPORTATEUR', 'ETRANGER', 'CONFRERE')),
  company        text NOT NULL DEFAULT 'realtech' CHECK (company IN ('realtech', 'albouraq', 'both')),
  contact_name   text,
  phone          text,
  phone2         text,
  email          text,
  address        text,
  city           text,
  country        text NOT NULL DEFAULT 'Sénégal',
  currency       text NOT NULL DEFAULT 'XOF' CHECK (currency IN ('XOF', 'USD', 'EUR', 'CNY')),
  payment_terms  text NOT NULL DEFAULT 'COMPTANT' CHECK (payment_terms IN ('COMPTANT', 'ACOMPTE', 'CREDIT')),
  deposit_pct    numeric(5,2),
  credit_days    int,
  lead_days      int,
  notes          text,
  status         text NOT NULL DEFAULT 'ACTIF' CHECK (status IN ('ACTIF', 'ARCHIVE')),
  created_by     uuid REFERENCES app.users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS suppliers_status_idx ON app.suppliers (status);

-- ── Produits d'un fournisseur (prix, référence, fournisseur principal) ──────
CREATE TABLE IF NOT EXISTS app.supplier_products (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id     uuid NOT NULL REFERENCES app.suppliers(id) ON DELETE CASCADE,
  product_id      uuid NOT NULL REFERENCES app.products(id) ON DELETE CASCADE,
  supplier_ref    text,
  last_price      numeric(14,2),           -- dans la devise de last_currency
  last_currency   text,
  last_cost       numeric(14,2),           -- coût de revient unitaire en F CFA, frais compris
  last_date       date,
  is_primary      boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (supplier_id, product_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS supplier_products_one_primary ON app.supplier_products (product_id) WHERE is_primary;
CREATE INDEX IF NOT EXISTS supplier_products_product_idx ON app.supplier_products (product_id);

-- ── Bons de commande fournisseur ────────────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS app.purchase_order_seq START 1;

CREATE TABLE IF NOT EXISTS app.purchase_orders (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number             text NOT NULL UNIQUE
                       DEFAULT ('BCF-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('app.purchase_order_seq')::text, 4, '0')),
  company            text NOT NULL DEFAULT 'realtech' CHECK (company IN ('realtech', 'albouraq')),
  supplier_id        uuid NOT NULL REFERENCES app.suppliers(id) ON DELETE RESTRICT,
  source             text NOT NULL DEFAULT 'BON' CHECK (source IN ('BON', 'RECEPTION_DIRECTE', 'CONFRERE')),
  order_date         date NOT NULL DEFAULT CURRENT_DATE,
  expected_date      date,
  currency           text NOT NULL DEFAULT 'XOF' CHECK (currency IN ('XOF', 'USD', 'EUR', 'CNY')),
  exchange_rate      numeric(14,4) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),  -- F CFA pour 1 unité de devise
  fees_transport     numeric(14,2) NOT NULL DEFAULT 0 CHECK (fees_transport >= 0),
  fees_customs       numeric(14,2) NOT NULL DEFAULT 0 CHECK (fees_customs >= 0),
  fees_forwarder     numeric(14,2) NOT NULL DEFAULT 0 CHECK (fees_forwarder >= 0),
  fees_other         numeric(14,2) NOT NULL DEFAULT 0 CHECK (fees_other >= 0),
  subtotal           numeric(14,2) NOT NULL DEFAULT 0,   -- dans la devise du bon
  total_xof          numeric(14,2) NOT NULL DEFAULT 0,   -- contre-valeur + frais
  status             text NOT NULL DEFAULT 'BROUILLON'
                       CHECK (status IN ('BROUILLON', 'A_VALIDER', 'ENVOYE', 'PARTIEL', 'RECU', 'SOLDE', 'ANNULE')),
  notes              text,
  supplier_invoice_ref text,
  supplier_invoice_url text,
  due_date           date,                              -- échéance de paiement
  created_by         uuid REFERENCES app.users(id) ON DELETE SET NULL,
  submitted_at       timestamptz,
  validated_by       uuid REFERENCES app.users(id) ON DELETE SET NULL,
  validated_at       timestamptz,
  rejected_reason    text,
  cancel_reason      text,
  cancelled_at       timestamptz,
  received_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS purchase_orders_supplier_idx ON app.purchase_orders (supplier_id);
CREATE INDEX IF NOT EXISTS purchase_orders_status_idx ON app.purchase_orders (status);

CREATE TABLE IF NOT EXISTS app.purchase_order_lines (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id uuid NOT NULL REFERENCES app.purchase_orders(id) ON DELETE CASCADE,
  position          int NOT NULL DEFAULT 0,
  product_id        uuid REFERENCES app.products(id) ON DELETE RESTRICT,   -- NULL = article hors catalogue
  label             text NOT NULL,
  supplier_ref      text,
  quantity          int NOT NULL CHECK (quantity > 0),
  unit_price        numeric(14,2) NOT NULL CHECK (unit_price >= 0),     -- dans la devise du bon
  landed_unit_cost  numeric(14,2) NOT NULL DEFAULT 0,                   -- F CFA, frais répartis
  qty_received      int NOT NULL DEFAULT 0 CHECK (qty_received >= 0),
  qty_refused       int NOT NULL DEFAULT 0 CHECK (qty_refused >= 0)
);
CREATE INDEX IF NOT EXISTS purchase_order_lines_po_idx ON app.purchase_order_lines (purchase_order_id);

-- ── Réceptions ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS app.purchase_receptions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id  uuid NOT NULL REFERENCES app.purchase_orders(id) ON DELETE RESTRICT,
  received_on        date NOT NULL DEFAULT CURRENT_DATE,
  received_by        uuid REFERENCES app.users(id) ON DELETE SET NULL,
  delivery_note_ref  text,
  photo_url          text,
  notes              text,
  created_by         uuid REFERENCES app.users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS purchase_receptions_po_idx ON app.purchase_receptions (purchase_order_id);

CREATE TABLE IF NOT EXISTS app.purchase_reception_lines (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reception_id      uuid NOT NULL REFERENCES app.purchase_receptions(id) ON DELETE CASCADE,
  po_line_id        uuid NOT NULL REFERENCES app.purchase_order_lines(id) ON DELETE RESTRICT,
  qty_received      int NOT NULL DEFAULT 0 CHECK (qty_received >= 0),
  qty_refused       int NOT NULL DEFAULT 0 CHECK (qty_refused >= 0),
  refuse_reason     text,
  unit_cost         numeric(14,2) NOT NULL DEFAULT 0
);

-- ── Lots de stock ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS app.stock_lots (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id         uuid NOT NULL REFERENCES app.products(id) ON DELETE RESTRICT,
  source             text NOT NULL CHECK (source IN ('RECEPTION', 'OUVERTURE', 'INVENTAIRE')),
  supplier_id        uuid REFERENCES app.suppliers(id) ON DELETE SET NULL,
  purchase_order_id  uuid REFERENCES app.purchase_orders(id) ON DELETE SET NULL,
  reception_id       uuid REFERENCES app.purchase_receptions(id) ON DELETE SET NULL,
  received_on        date NOT NULL DEFAULT CURRENT_DATE,
  qty_initial        int NOT NULL CHECK (qty_initial >= 0),
  qty_remaining      int NOT NULL CHECK (qty_remaining >= 0),
  unit_cost          numeric(14,2) NOT NULL DEFAULT 0,
  delivery_note_ref  text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (qty_remaining <= qty_initial)
);
CREATE INDEX IF NOT EXISTS stock_lots_product_idx ON app.stock_lots (product_id, received_on, created_at);

-- Ce que chaque mouvement a pris (sortie, quantité > 0) ou rendu (entrée de retour) dans chaque lot
CREATE TABLE IF NOT EXISTS app.stock_lot_moves (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_id       uuid NOT NULL REFERENCES app.stock_lots(id) ON DELETE CASCADE,
  movement_id  uuid NOT NULL REFERENCES app.stock_mouvement(id) ON DELETE CASCADE,
  quantity     int NOT NULL,                -- > 0 : retiré du lot ; < 0 : rendu au lot
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_lot_moves_movement_idx ON app.stock_lot_moves (movement_id);
CREATE INDEX IF NOT EXISTS stock_lot_moves_lot_idx ON app.stock_lot_moves (lot_id);

-- ── Origine des mouvements de stock ─────────────────────────────────────────
ALTER TABLE app.stock_mouvement
  ADD COLUMN IF NOT EXISTS supplier_id       uuid REFERENCES app.suppliers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS purchase_order_id uuid REFERENCES app.purchase_orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reception_id      uuid REFERENCES app.purchase_receptions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS lot_id            uuid REFERENCES app.stock_lots(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reason            text;
CREATE INDEX IF NOT EXISTS stock_mouvement_po_idx ON app.stock_mouvement (purchase_order_id);

-- ── Paiements fournisseurs ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS app.supplier_payments (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id        uuid NOT NULL REFERENCES app.suppliers(id) ON DELETE RESTRICT,
  purchase_order_id  uuid REFERENCES app.purchase_orders(id) ON DELETE SET NULL,
  amount             numeric(14,2) NOT NULL CHECK (amount > 0),     -- F CFA
  method             text NOT NULL DEFAULT 'cash' CHECK (method IN ('cash', 'wave', 'orange_money', 'transfer', 'cheque')),
  paid_on            date NOT NULL DEFAULT CURRENT_DATE,
  reference          text,
  receipt_url        text,
  is_advance         boolean NOT NULL DEFAULT false,
  depense_id         uuid REFERENCES app.depenses(id) ON DELETE SET NULL,
  status             text NOT NULL DEFAULT 'ACTIF' CHECK (status IN ('ACTIF', 'ANNULE')),
  cancel_reason      text,
  created_by         uuid REFERENCES app.users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS supplier_payments_supplier_idx ON app.supplier_payments (supplier_id);
CREATE INDEX IF NOT EXISTS supplier_payments_po_idx ON app.supplier_payments (purchase_order_id);

COMMIT;
