-- Fil d'activité de l'application mobile : état « lu » par utilisateur et
-- téléphones qui reçoivent les notifications push (Firebase Cloud Messaging).
-- Prérequis : 20261206_immobilier.sql (crée app.activity_events).
-- À exécuter une fois sur la base partagée.

BEGIN;

-- Dernier événement vu par chaque utilisateur (badge « non lus »)
CREATE TABLE IF NOT EXISTS app.activity_reads (
  user_id       uuid PRIMARY KEY REFERENCES app.users(id) ON DELETE CASCADE,
  last_read_id  bigint NOT NULL DEFAULT 0,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Appareils enregistrés pour les notifications push
CREATE TABLE IF NOT EXISTS app.push_devices (
  token         text PRIMARY KEY,                     -- jeton FCM de l'appareil
  user_id       uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
  platform      text NOT NULL DEFAULT 'android' CHECK (platform IN ('android','ios','web')),
  device_name   text,
  -- Préférences : types d'événements à notifier (NULL = réglage par défaut)
  prefs         jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  disabled_at   timestamptz,                          -- jeton refusé par Firebase
  last_error    text
);
CREATE INDEX IF NOT EXISTS idx_push_devices_user ON app.push_devices (user_id) WHERE disabled_at IS NULL;

COMMIT;
