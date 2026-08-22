-- Durable integration jobs for Athena imports and future sync providers.
CREATE TABLE IF NOT EXISTS integration_sync_jobs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  integration_id UUID REFERENCES external_integrations(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('import_contacts', 'sync_contacts')),
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  idempotency_key TEXT,
  total_items INTEGER NOT NULL DEFAULT 0,
  processed_items INTEGER NOT NULL DEFAULT 0,
  created_items INTEGER NOT NULL DEFAULT 0,
  updated_items INTEGER NOT NULL DEFAULT 0,
  failed_items INTEGER NOT NULL DEFAULT 0,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_summary TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(account_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_integration_sync_jobs_account_created
  ON integration_sync_jobs(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_integration_sync_jobs_queue
  ON integration_sync_jobs(status, created_at)
  WHERE status IN ('queued', 'running');

ALTER TABLE integration_sync_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS integration_sync_jobs_select ON integration_sync_jobs;
CREATE POLICY integration_sync_jobs_select ON integration_sync_jobs
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS integration_sync_jobs_insert ON integration_sync_jobs;
CREATE POLICY integration_sync_jobs_insert ON integration_sync_jobs
  FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS integration_sync_jobs_update ON integration_sync_jobs;
CREATE POLICY integration_sync_jobs_update ON integration_sync_jobs
  FOR UPDATE USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));
