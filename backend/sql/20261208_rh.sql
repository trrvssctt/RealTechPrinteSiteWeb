-- Module RH & paie (phase 3) : employés, contrats, pointage, congés, heures sup,
-- avances, primes, paie mensuelle et bulletins. Deux sociétés : RealTech Print
-- (realtech) et Al Bouraq Construction (albouraq).
-- Prérequis : 20261206_immobilier.sql et 20261207_activity_push.sql.
-- À exécuter une fois sur la base partagée (idempotent).

BEGIN;

CREATE SEQUENCE IF NOT EXISTS app.hr_employee_seq;
CREATE SEQUENCE IF NOT EXISTS app.hr_contract_seq;

-- ─── Départements ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS app.hr_departments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company     text NOT NULL DEFAULT 'realtech' CHECK (company IN ('realtech','albouraq')),
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company, name)
);

-- ─── Employés ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS app.hr_employees (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company           text NOT NULL DEFAULT 'realtech' CHECK (company IN ('realtech','albouraq')),
  matricule         text NOT NULL UNIQUE DEFAULT ('RT-EMP-' || lpad(nextval('app.hr_employee_seq')::text, 3, '0')),
  first_name        text NOT NULL,
  last_name         text NOT NULL,
  phone             text NOT NULL,                -- WhatsApp, identifiant du portail
  email             text,
  gender            text CHECK (gender IN ('M','F')),
  birth_date        date,
  address           text,
  id_number         text,                          -- CNI
  department_id     uuid REFERENCES app.hr_departments(id) ON DELETE SET NULL,
  position          text,
  is_cadre          boolean NOT NULL DEFAULT false, -- IPRES régime complémentaire cadre
  family_parts      numeric(3,1) NOT NULL DEFAULT 1, -- parts fiscales (IR)
  hire_date         date NOT NULL DEFAULT CURRENT_DATE,
  status            text NOT NULL DEFAULT 'ACTIF' CHECK (status IN ('ACTIF','SUSPENDU','SORTI')),
  exit_date         date,
  pay_method        text NOT NULL DEFAULT 'WAVE' CHECK (pay_method IN ('WAVE','ORANGE_MONEY','VIREMENT','ESPECES','CHEQUE')),
  pay_account       text,                          -- numéro Wave/OM ou RIB
  emergency_name    text,
  emergency_phone   text,
  photo_url         text,
  notes             text,
  -- Accès au portail employé (compte app.users lié, code personnel haché dessus)
  user_id           uuid UNIQUE REFERENCES app.users(id) ON DELETE SET NULL,
  portal_code_set_at timestamptz,
  leave_opening_balance numeric(5,1) NOT NULL DEFAULT 0, -- reprise du solde à la création
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_employees_phone ON app.hr_employees (right(regexp_replace(phone, '\D', '', 'g'), 9)) WHERE deleted_at IS NULL;

-- ─── Contrats de travail (un seul ACTIF par employé) ───────────────────────
CREATE TABLE IF NOT EXISTS app.hr_contracts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference        text NOT NULL UNIQUE DEFAULT ('RT-CTR-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('app.hr_contract_seq')::text, 3, '0')),
  employee_id      uuid NOT NULL REFERENCES app.hr_employees(id) ON DELETE CASCADE,
  contract_type    text NOT NULL CHECK (contract_type IN ('CDI','CDD','STAGE','PRESTATION')),
  position         text,
  start_date       date NOT NULL,
  end_date         date,
  trial_end        date,
  weekly_hours     numeric(4,1) NOT NULL DEFAULT 40,
  base_salary      numeric(12,0) NOT NULL CHECK (base_salary >= 0),
  -- Indemnités fixes mensuelles : [{ "label": "Indemnité de transport", "amount": 26000, "taxable": false }]
  allowances       jsonb NOT NULL DEFAULT '[]',
  work_location    text,
  clauses          text,
  status           text NOT NULL DEFAULT 'ACTIF' CHECK (status IN ('ACTIF','SUSPENDU','TERMINE','RESILIE','RENOUVELE')),
  previous_id      uuid REFERENCES app.hr_contracts(id),
  renewal_count    int NOT NULL DEFAULT 0,
  signed_doc_url   text,
  end_reason       text,
  ended_at         timestamptz,
  history          jsonb NOT NULL DEFAULT '[]',   -- [{at, by, action, reason, changes}]
  expiry_alerted_at timestamptz,
  created_by       uuid REFERENCES app.users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (contract_type = 'CDI' OR end_date IS NOT NULL),
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_contract_active ON app.hr_contracts (employee_id) WHERE status IN ('ACTIF','SUSPENDU');

-- ─── Pointage (une ligne par employé et par jour) ──────────────────────────
CREATE TABLE IF NOT EXISTS app.hr_attendance (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id   uuid NOT NULL REFERENCES app.hr_employees(id) ON DELETE CASCADE,
  day           date NOT NULL,
  clock_in      timestamptz,
  clock_out     timestamptz,
  late_minutes  int NOT NULL DEFAULT 0,
  source        text NOT NULL DEFAULT 'portail' CHECK (source IN ('portail','admin','mobile')),
  note          text,
  edited_by     uuid REFERENCES app.users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, day)
);

-- ─── Demandes : congés et justifications d'absence ou de retard ────────────
CREATE TABLE IF NOT EXISTS app.hr_leaves (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id   uuid NOT NULL REFERENCES app.hr_employees(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('ANNUEL','MALADIE','MATERNITE','PERMISSION','SANS_SOLDE','JUSTIFICATION')),
  start_date    date NOT NULL,
  end_date      date NOT NULL,
  half_day      boolean NOT NULL DEFAULT false,
  days          numeric(5,1) NOT NULL,           -- jours ouvrés décomptés
  -- Justification : 'ABSENCE' ou 'RETARD', et motif choisi
  justify_type  text CHECK (justify_type IN ('ABSENCE','RETARD')),
  reason        text,
  doc_url       text,
  status        text NOT NULL DEFAULT 'EN_ATTENTE' CHECK (status IN ('EN_ATTENTE','VALIDEE','REFUSEE','ANNULEE')),
  decided_by    uuid REFERENCES app.users(id),
  decided_at    timestamptz,
  decision_note text,
  created_by    uuid REFERENCES app.users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_hr_leaves_emp ON app.hr_leaves (employee_id, start_date);

-- ─── Heures supplémentaires ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS app.hr_overtime (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id   uuid NOT NULL REFERENCES app.hr_employees(id) ON DELETE CASCADE,
  day           date NOT NULL,
  start_time    time NOT NULL,
  end_time      time NOT NULL,
  minutes       int NOT NULL CHECK (minutes > 0),
  kind          text NOT NULL DEFAULT 'JOUR' CHECK (kind IN ('JOUR','NUIT','DIMANCHE_FERIE')),
  reason        text NOT NULL,
  status        text NOT NULL DEFAULT 'EN_ATTENTE' CHECK (status IN ('EN_ATTENTE','VALIDEE','REFUSEE','ANNULEE')),
  approved_minutes int,
  decided_by    uuid REFERENCES app.users(id),
  decided_at    timestamptz,
  decision_note text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ─── Avances et prêts (retenue mensuelle sur les paies) ────────────────────
CREATE TABLE IF NOT EXISTS app.hr_advances (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id   uuid NOT NULL REFERENCES app.hr_employees(id) ON DELETE CASCADE,
  kind          text NOT NULL DEFAULT 'AVANCE' CHECK (kind IN ('AVANCE','PRET')),
  amount        numeric(12,0) NOT NULL CHECK (amount > 0),   -- montant total
  months        int NOT NULL CHECK (months BETWEEN 1 AND 24),
  monthly       numeric(12,0) NOT NULL,                       -- retenue par mois
  first_period  text,                                         -- 'YYYY-MM' de la 1re retenue
  repaid        numeric(12,0) NOT NULL DEFAULT 0,
  reason        text NOT NULL,
  status        text NOT NULL DEFAULT 'EN_ATTENTE' CHECK (status IN ('EN_ATTENTE','EN_COURS','REMBOURSEE','REFUSEE','ANNULEE')),
  paid_out_at   timestamptz,                                  -- remise de l'argent à l'employé
  decided_by    uuid REFERENCES app.users(id),
  decided_at    timestamptz,
  decision_note text,
  created_by    uuid REFERENCES app.users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ─── Primes (payées une seule fois, sur la paie du mois indiqué) ───────────
CREATE TABLE IF NOT EXISTS app.hr_bonuses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id   uuid NOT NULL REFERENCES app.hr_employees(id) ON DELETE CASCADE,
  period        text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  label         text NOT NULL,
  amount        numeric(12,0) NOT NULL CHECK (amount > 0),
  taxable       boolean NOT NULL DEFAULT true,
  payslip_id    uuid,                                         -- bulletin qui l'a payée
  created_by    uuid REFERENCES app.users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ─── Paie mensuelle : une campagne par société et par mois ─────────────────
CREATE TABLE IF NOT EXISTS app.hr_payroll_runs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company       text NOT NULL CHECK (company IN ('realtech','albouraq')),
  period        text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  status        text NOT NULL DEFAULT 'BROUILLON' CHECK (status IN ('BROUILLON','VALIDEE','PAYEE')),
  totals        jsonb NOT NULL DEFAULT '{}',
  validated_by  uuid REFERENCES app.users(id),
  validated_at  timestamptz,
  paid_at       timestamptz,
  paid_by       uuid REFERENCES app.users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company, period)
);

CREATE TABLE IF NOT EXISTS app.hr_payslips (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id        uuid NOT NULL REFERENCES app.hr_payroll_runs(id) ON DELETE CASCADE,
  employee_id   uuid NOT NULL REFERENCES app.hr_employees(id) ON DELETE CASCADE,
  number        text NOT NULL UNIQUE,                   -- BP-2026-11-001
  -- Lignes figées du bulletin : [{code,label,base,rate,gain,retenue,employer}]
  lines         jsonb NOT NULL,
  snapshot      jsonb NOT NULL,                         -- identité, contrat, compteurs du mois
  gross         numeric(12,0) NOT NULL,
  deductions    numeric(12,0) NOT NULL,
  net           numeric(12,0) NOT NULL,
  employer_cost numeric(12,0) NOT NULL,
  warnings      jsonb NOT NULL DEFAULT '[]',
  pay_method    text,
  paid_at       timestamptz,
  sent_at       timestamptz,
  send_error    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, employee_id)
);

-- Paramètres RH (horaires, règles, taux) : modifiables dans Admin › RH › Paramètres
INSERT INTO app.settings (key, value, description, updated_at)
VALUES ('hr_settings', '{}'::jsonb, 'Paramètres RH et paie (horaires, règles, taux)', now())
ON CONFLICT (key) DO NOTHING;

COMMIT;
