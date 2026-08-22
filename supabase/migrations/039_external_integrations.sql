-- Configurable external integrations for Athena and future providers.
-- Secrets are stored encrypted by the application; this table never stores
-- plaintext access tokens by design.

CREATE TABLE IF NOT EXISTS external_integrations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  display_name TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT false,
  base_url TEXT,
  auth_type TEXT NOT NULL DEFAULT 'none'
    CHECK (auth_type IN ('none', 'bearer', 'api_key', 'basic', 'custom')),
  encrypted_credentials TEXT,
  request_defaults JSONB NOT NULL DEFAULT '{}'::jsonb,
  field_mapping JSONB NOT NULL DEFAULT '{}'::jsonb,
  sync_options JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_tested_at TIMESTAMPTZ,
  last_sync_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(account_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_external_integrations_account
  ON external_integrations(account_id);

ALTER TABLE external_integrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS external_integrations_select ON external_integrations;
CREATE POLICY external_integrations_select ON external_integrations
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS external_integrations_insert ON external_integrations;
CREATE POLICY external_integrations_insert ON external_integrations
  FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS external_integrations_update ON external_integrations;
CREATE POLICY external_integrations_update ON external_integrations
  FOR UPDATE USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS external_integrations_delete ON external_integrations;
CREATE POLICY external_integrations_delete ON external_integrations
  FOR DELETE USING (is_account_member(account_id, 'admin'));
