-- Deal identity and loss metadata for Athena/Aposta Nacional sync.
ALTER TABLE deals
  ADD COLUMN IF NOT EXISTS external_id TEXT,
  ADD COLUMN IF NOT EXISTS loss_reason TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS deals_account_external_id_uidx
  ON deals(account_id, external_id)
  WHERE external_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_deals_account_status
  ON deals(account_id, status);
