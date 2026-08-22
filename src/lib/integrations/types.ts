export type ExternalAuthType = 'none' | 'bearer' | 'api_key' | 'basic' | 'custom';

export interface AthenaFieldMapping {
  externalId?: string;
  phone?: string;
  email?: string;
  name?: string;
  company?: string;
  taxId?: string;
  source?: string;
  registeredAt?: string;
  tags?: string;
  customFields?: string;
}

export interface AthenaSyncOptions {
  contactEndpoint?: string;
  importEndpoint?: string;
  timeoutMs?: number;
  pageSize?: number;
  batchSize?: number;
  maxRetries?: number;
  verifyTls?: boolean;
}

export interface ExternalIntegrationConfig {
  id: string;
  accountId: string;
  provider: string;
  displayName: string;
  enabled: boolean;
  baseUrl: string | null;
  authType: ExternalAuthType;
  requestDefaults: Record<string, string>;
  fieldMapping: AthenaFieldMapping;
  syncOptions: AthenaSyncOptions;
  lastTestedAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface ExternalIntegrationSecrets {
  bearerToken?: string;
  apiKey?: string;
  apiKeyHeader?: string;
  username?: string;
  password?: string;
  customHeaders?: Record<string, string>;
}

export const DEFAULT_ATHENA_MAPPING: AthenaFieldMapping = {
  externalId: 'external_id',
  phone: 'phone',
  email: 'email',
  name: 'name',
  company: 'company',
  taxId: 'tax_id',
  source: 'source',
  registeredAt: 'registered_at',
  tags: 'tags',
  customFields: 'custom_fields',
};

export const DEFAULT_ATHENA_SYNC_OPTIONS: AthenaSyncOptions = {
  contactEndpoint: '/contacts',
  importEndpoint: '/contacts/import',
  timeoutMs: 15_000,
  pageSize: 100,
  batchSize: 200,
  maxRetries: 3,
  verifyTls: true,
};
