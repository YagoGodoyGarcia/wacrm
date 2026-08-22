-- Aposta Nacional / Athena contact identity foundation
-- Adds stable external identity and import metadata while preserving
-- existing account-scoped contacts. Phone becomes optional because
-- Athena may initially provide only phone or only email.

ALTER TABLE contacts
  ALTER COLUMN phone DROP NOT NULL;

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS external_id TEXT,
  ADD COLUMN IF NOT EXISTS tax_id TEXT,
  ADD COLUMN IF NOT EXISTS source TEXT,
  ADD COLUMN IF NOT EXISTS registered_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_account_external_id
  ON contacts (account_id, external_id)
  WHERE external_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_account_tax_id
  ON contacts (account_id, tax_id)
  WHERE tax_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_account_registered_at
  ON contacts (account_id, registered_at);

COMMENT ON COLUMN contacts.external_id IS
  'Stable identifier from the external source, such as Athena.';
COMMENT ON COLUMN contacts.tax_id IS
  'CPF or another external tax/document identifier.';
COMMENT ON COLUMN contacts.source IS
  'Origin system or acquisition source for the contact.';
COMMENT ON COLUMN contacts.registered_at IS
  'Original registration timestamp from the external source.';
