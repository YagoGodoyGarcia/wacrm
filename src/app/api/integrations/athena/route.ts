import { NextResponse } from 'next/server';

import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account';
import { encrypt } from '@/lib/whatsapp/encryption';
import {
  DEFAULT_ATHENA_MAPPING,
  DEFAULT_ATHENA_DEAL_MAPPING,
  DEFAULT_ATHENA_SYNC_OPTIONS,
  type ExternalAuthType,
  type ExternalIntegrationSecrets,
} from '@/lib/integrations/types';

const PROVIDER = 'athena';

function isAuthType(value: unknown): value is ExternalAuthType {
  return value === 'none' || value === 'bearer' || value === 'api_key' || value === 'basic' || value === 'custom';
}

function cleanCredentials(value: unknown): ExternalIntegrationSecrets | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const result: ExternalIntegrationSecrets = {};
  for (const key of ['bearerToken', 'apiKey', 'apiKeyHeader', 'username', 'password'] as const) {
    if (typeof input[key] === 'string' && input[key].trim()) result[key] = input[key].trim();
  }
  if (input.customHeaders && typeof input.customHeaders === 'object' && !Array.isArray(input.customHeaders)) {
    result.customHeaders = Object.fromEntries(
      Object.entries(input.customHeaders as Record<string, unknown>)
        .filter(([, headerValue]) => typeof headerValue === 'string')
        .map(([headerName, headerValue]) => [headerName, (headerValue as string).trim()]),
    );
  }
  return result;
}

function publicConfig(row: Record<string, unknown> | null) {
  return {
    configured: Boolean(row),
    id: (row?.id as string | null) ?? null,
    provider: PROVIDER,
    display_name: (row?.display_name as string | null) ?? 'Athena',
    enabled: row?.enabled === true,
    base_url: (row?.base_url as string | null) ?? null,
    auth_type: (row?.auth_type as ExternalAuthType | null) ?? 'none',
    request_defaults: (row?.request_defaults as Record<string, string> | null) ?? {},
    field_mapping: (row?.field_mapping as Record<string, string> | null) ?? DEFAULT_ATHENA_MAPPING,
    deal_mapping: (row?.deal_mapping as Record<string, string> | null) ?? DEFAULT_ATHENA_DEAL_MAPPING,
    sync_options: (row?.sync_options as Record<string, unknown> | null) ?? DEFAULT_ATHENA_SYNC_OPTIONS,
    credentials_configured: Boolean(row?.encrypted_credentials),
    last_tested_at: (row?.last_tested_at as string | null) ?? null,
    last_sync_at: (row?.last_sync_at as string | null) ?? null,
    last_error: (row?.last_error as string | null) ?? null,
  };
}

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const { data, error } = await ctx.supabase
      .from('external_integrations')
      .select('id, provider, display_name, enabled, base_url, auth_type, request_defaults, field_mapping, deal_mapping, sync_options, encrypted_credentials, last_tested_at, last_sync_at, last_error')
      .eq('account_id', ctx.accountId)
      .eq('provider', PROVIDER)
      .maybeSingle();
    if (error) {
      console.error('[athena/config] get error:', error);
      return NextResponse.json({ error: 'Failed to load Athena configuration' }, { status: 500 });
    }
    return NextResponse.json({ data: publicConfig(data as Record<string, unknown> | null) });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Request body must be a JSON object' }, { status: 400 });
    }

    const authType = body.auth_type ?? 'none';
    if (!isAuthType(authType)) {
      return NextResponse.json({ error: 'Invalid auth_type' }, { status: 400 });
    }
    if (body.base_url !== undefined && body.base_url !== null && typeof body.base_url !== 'string') {
      return NextResponse.json({ error: 'base_url must be a string or null' }, { status: 400 });
    }

    const { data: existing, error: existingError } = await ctx.supabase
      .from('external_integrations')
      .select('id, encrypted_credentials')
      .eq('account_id', ctx.accountId)
      .eq('provider', PROVIDER)
      .maybeSingle();
    if (existingError) throw existingError;

    let encryptedCredentials = (existing?.encrypted_credentials as string | null) ?? null;
    if (body.credentials !== undefined) {
      const credentials = cleanCredentials(body.credentials);
      encryptedCredentials = credentials ? encrypt(JSON.stringify(credentials)) : null;
    }

    const row = {
      account_id: ctx.accountId,
      created_by: ctx.userId,
      provider: PROVIDER,
      display_name: typeof body.display_name === 'string' && body.display_name.trim() ? body.display_name.trim() : 'Athena',
      enabled: body.enabled === true,
      base_url: typeof body.base_url === 'string' && body.base_url.trim() ? body.base_url.trim().replace(/\/$/, '') : null,
      auth_type: authType,
      encrypted_credentials: encryptedCredentials,
      request_defaults: body.request_defaults && typeof body.request_defaults === 'object' && !Array.isArray(body.request_defaults) ? body.request_defaults : {},
      field_mapping: body.field_mapping && typeof body.field_mapping === 'object' && !Array.isArray(body.field_mapping) ? body.field_mapping : DEFAULT_ATHENA_MAPPING,
      deal_mapping: body.deal_mapping && typeof body.deal_mapping === 'object' && !Array.isArray(body.deal_mapping) ? body.deal_mapping : DEFAULT_ATHENA_DEAL_MAPPING,
      sync_options: body.sync_options && typeof body.sync_options === 'object' && !Array.isArray(body.sync_options) ? body.sync_options : DEFAULT_ATHENA_SYNC_OPTIONS,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await ctx.supabase
      .from('external_integrations')
      .upsert(row, { onConflict: 'account_id,provider' })
      .select('id, provider, display_name, enabled, base_url, auth_type, request_defaults, field_mapping, deal_mapping, sync_options, encrypted_credentials, last_tested_at, last_sync_at, last_error')
      .single();
    if (error) throw error;
    return NextResponse.json({ data: publicConfig(data as Record<string, unknown>) });
  } catch (error) {
    return toErrorResponse(error);
  }
}
