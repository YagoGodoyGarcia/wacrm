-- Configurable outbound mapping for Athena business/deal synchronization.
ALTER TABLE external_integrations
  ADD COLUMN IF NOT EXISTS deal_mapping JSONB NOT NULL DEFAULT '{}'::jsonb;
