import { after } from 'next/server';

import { requireApiKey } from '@/lib/auth/api-context';
import { fail, ok, toApiErrorResponse } from '@/lib/api/v1/respond';
import {
  findOrCreateContact,
  resolveAuditUserId,
  setContactCustomFields,
  setContactTags,
} from '@/lib/api/v1/contacts';

interface ImportContactPayload {
  phone?: string | null;
  email?: string | null;
  name?: string | null;
  company?: string | null;
  external_id?: string | null;
  externalId?: string | null;
  tax_id?: string | null;
  usuario_id?: string | null;
  source?: string | null;
  registered_at?: string | null;
  tags?: Array<string | { name?: string; color?: string }>;
  tag_names?: string[];
  custom_fields?: Record<string, unknown>;
}

function normalizePayload(value: unknown): ImportContactPayload | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as ImportContactPayload;
}

function normalizeTags(contact: ImportContactPayload): string[] {
  const fromTags = (contact.tags ?? []).flatMap((tag) => {
    if (typeof tag === 'string') return [tag];
    return typeof tag.name === 'string' ? [tag.name] : [];
  });
  return [...new Set([...(contact.tag_names ?? []), ...fromTags].filter(Boolean))];
}

async function processImport(
  db: Parameters<typeof findOrCreateContact>[0],
  jobId: string,
  accountId: string,
  auditUserId: string,
  contacts: ImportContactPayload[],
) {
  let processed = 0;
  let created = 0;
  let updated = 0;
  let failed = 0;
  const errors: string[] = [];

  await db.from('integration_sync_jobs').update({
    status: 'running',
    started_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq('id', jobId).eq('account_id', accountId);

  for (const contact of contacts) {
    try {
      const externalId = contact.external_id ?? contact.externalId ?? contact.usuario_id ?? null;
      const result = await findOrCreateContact(db, accountId, auditUserId, {
        phone: contact.phone,
        email: contact.email,
        name: contact.name,
        company: contact.company,
        external_id: externalId,
        tax_id: contact.tax_id,
        source: contact.source,
        registered_at: contact.registered_at,
        custom_fields: contact.custom_fields,
      });
      if (contact.custom_fields && typeof contact.custom_fields === 'object') {
        await setContactCustomFields(db, accountId, auditUserId, result.id, contact.custom_fields);
      }
      const tags = normalizeTags(contact);
      if (tags.length > 0) await setContactTags(db, accountId, auditUserId, result.id, tags);
      if (result.created) created++;
      else updated++;
    } catch (error) {
      failed++;
      if (errors.length < 20) errors.push(error instanceof Error ? error.message : 'Unknown import error');
    } finally {
      processed++;
      if (processed % 25 === 0 || processed === contacts.length) {
        await db.from('integration_sync_jobs').update({
          processed_items: processed,
          created_items: created,
          updated_items: updated,
          failed_items: failed,
          error_summary: errors.length ? errors.join('; ') : null,
          updated_at: new Date().toISOString(),
        }).eq('id', jobId).eq('account_id', accountId);
      }
    }
  }

  await db.from('integration_sync_jobs').update({
    status: failed > 0 && failed === contacts.length ? 'failed' : 'completed',
    processed_items: processed,
    created_items: created,
    updated_items: updated,
    failed_items: failed,
    error_summary: errors.length ? errors.join('; ') : null,
    completed_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq('id', jobId).eq('account_id', accountId);
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'contacts:write');
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const rawContacts = Array.isArray(body?.contacts) ? body.contacts : null;
    if (!rawContacts) return fail('bad_request', "'contacts' must be an array", 400);
    if (rawContacts.length === 0) return fail('bad_request', "'contacts' must not be empty", 400);
    if (rawContacts.length > 2000) return fail('bad_request', "'contacts' cannot contain more than 2,000 items", 400);

    const contacts = rawContacts.map(normalizePayload);
    if (contacts.some((contact) => contact === null)) return fail('bad_request', 'Every contact must be a JSON object', 400);

    const idempotencyKey = request.headers.get('idempotency-key')?.trim() || null;
    if (idempotencyKey) {
      const { data: existing } = await ctx.supabase
        .from('integration_sync_jobs')
        .select('id, status, total_items, processed_items, created_items, updated_items, failed_items')
        .eq('account_id', ctx.accountId)
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();
      if (existing) return ok({ job_id: existing.id, ...existing }, 200);
    }

    const { data: job, error } = await ctx.supabase
      .from('integration_sync_jobs')
      .insert({
        account_id: ctx.accountId,
        provider: 'athena',
        operation: 'import_contacts',
        idempotency_key: idempotencyKey,
        total_items: contacts.length,
        payload: { contacts },
      })
      .select('id, status, total_items, processed_items, created_items, updated_items, failed_items, created_at')
      .single();
    if (error || !job) return fail('internal', 'Failed to create import job', 500);

    const auditUserId = await resolveAuditUserId(ctx.supabase, ctx.accountId);
    after(() => processImport(ctx.supabase, job.id, ctx.accountId, auditUserId, contacts as ImportContactPayload[]));
    return ok({ job_id: job.id, ...job }, 202);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
