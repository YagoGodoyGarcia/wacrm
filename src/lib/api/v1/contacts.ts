// ============================================================
// Shared contact logic for the public API (v1) contact endpoints.
//
// Kept out of the route files so `GET/POST /api/v1/contacts` and
// `GET/PATCH /api/v1/contacts/{id}` share one serializer, one
// find-or-create (built on the same `findExistingContact` dedupe the
// webhook and send path use), and one tag-sync routine.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  findExistingContact,
  findExistingContactByExternalId,
  isUniqueViolation,
} from '@/lib/contacts/dedupe';
import { resolveImportTagIds } from '@/lib/contacts/resolve-import-tags';
import { sanitizePhoneForMeta, isValidE164 } from '@/lib/whatsapp/phone-utils';

/** Row select that embeds the contact's tags for serialization. */
export const CONTACT_SELECT = '*, contact_tags(tags(*)), contact_custom_values(value, custom_fields(field_name))';

export interface ApiContact {
  id: string;
  phone: string | null;
  name: string | null;
  email: string | null;
  company: string | null;
  avatar_url: string | null;
  external_id: string | null;
  tax_id: string | null;
  source: string | null;
  registered_at: string | null;
  custom_fields: Record<string, string>;
  tags: { id: string; name: string; color: string }[];
  created_at: string;
  updated_at: string;
}

/** Thrown by the helpers below; routes map `.status`/`.message`. */
export class ContactError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ContactError';
    this.status = status;
  }
}

type RawTagJoin = { tags: { id: string; name: string; color: string } | null };

/** Flatten a `CONTACT_SELECT` row into the public contact shape. */
export function serializeContact(row: Record<string, unknown>): ApiContact {
  const joins = (row.contact_tags as RawTagJoin[] | undefined) ?? [];
  return {
    id: row.id as string,
    phone: (row.phone as string | null) ?? null,
    name: (row.name as string | null) ?? null,
    email: (row.email as string | null) ?? null,
    company: (row.company as string | null) ?? null,
    avatar_url: (row.avatar_url as string | null) ?? null,
    external_id: (row.external_id as string | null) ?? null,
    tax_id: (row.tax_id as string | null) ?? null,
    source: (row.source as string | null) ?? null,
    registered_at: (row.registered_at as string | null) ?? null,
    custom_fields: (row.contact_custom_values as Array<{ value: string | null; custom_fields: { field_name: string } | null }> | undefined ?? [])
      .filter((v) => v.custom_fields?.field_name)
      .reduce<Record<string, string>>((fields, v) => {
        fields[v.custom_fields!.field_name] = v.value ?? '';
        return fields;
      }, {}),
    tags: joins
      .map((j) => j.tags)
      .filter((t): t is NonNullable<RawTagJoin['tags']> => t != null)
      .map((t) => ({ id: t.id, name: t.name, color: t.color })),
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
  };
}

/**
 * Resolve the audit `user_id` for API-created rows — the SINGLE source
 * of truth used by every public-API write (contacts, messages,
 * broadcasts, resolve-conversation), so the same key's writes are
 * always attributed to the same human. API callers have no logged-in
 * user, so — like the inbound webhook — we attribute writes to the
 * **WhatsApp config owner** (the webhook's own convention). Contacts
 * can be created before WhatsApp is connected, so we fall back to the
 * account owner when there's no config yet.
 */
export async function resolveAuditUserId(
  db: SupabaseClient,
  accountId: string
): Promise<string> {
  const { data: config } = await db
    .from('whatsapp_config')
    .select('user_id')
    .eq('account_id', accountId)
    .maybeSingle();
  const configOwner = config?.user_id as string | undefined;
  if (configOwner) return configOwner;

  const { data: account } = await db
    .from('accounts')
    .select('owner_user_id')
    .eq('id', accountId)
    .maybeSingle();
  const owner = account?.owner_user_id as string | undefined;
  if (!owner) {
    throw new ContactError('Account owner could not be resolved', 500);
  }
  return owner;
}

export interface ContactInput {
  phone?: string | null;
  name?: string | null;
  email?: string | null;
  company?: string | null;
  external_id?: string | null;
  tax_id?: string | null;
  source?: string | null;
  registered_at?: string | null;
  custom_fields?: Record<string, unknown>;
}

/**
 * Find (by fuzzy phone match) or create a contact in `accountId`.
 * Returns the contact id and whether it was created. Reuses the shared
 * `findExistingContact` dedupe + unique-violation race backstop so an
 * API-created contact is indistinguishable from a webhook-created one.
 */
async function updateExistingContact(
  db: SupabaseClient,
  accountId: string,
  contactId: string,
  input: ContactInput,
  normalizedPhone: string | null,
): Promise<void> {
  const updates: Record<string, unknown> = {};
  if (normalizedPhone) updates.phone = normalizedPhone;
  for (const field of ['name', 'email', 'company', 'external_id', 'tax_id', 'source', 'registered_at'] as const) {
    if (input[field] !== undefined) updates[field] = input[field];
  }
  if (Object.keys(updates).length === 0) return;
  updates.updated_at = new Date().toISOString();
  const { error } = await db
    .from('contacts')
    .update(updates)
    .eq('id', contactId)
    .eq('account_id', accountId);
  if (error) {
    console.error('[api/v1/contacts] existing contact update error:', error);
    throw new ContactError('Failed to update contact', 500);
  }
}

export async function findOrCreateContact(
  db: SupabaseClient,
  accountId: string,
  auditUserId: string,
  input: ContactInput
): Promise<{ id: string; created: boolean }> {
  const rawPhone = input.phone?.trim() ?? '';
  const sanitized = rawPhone ? sanitizePhoneForMeta(rawPhone) : null;
  if (!sanitized && !input.email?.trim()) {
    throw new ContactError("at least one of 'phone' or 'email' is required", 400);
  }
  if (sanitized && !isValidE164(sanitized)) {
    throw new ContactError(
      "'phone' must be a valid phone number in E.164 format (e.g. +14155550123)",
      400
    );
  }

  const existingByExternalId = input.external_id
    ? await findExistingContactByExternalId(db, accountId, input.external_id)
    : null;
  if (existingByExternalId) {
    await updateExistingContact(db, accountId, existingByExternalId.id, input, sanitized);
    return { id: existingByExternalId.id, created: false };
  }

  const existing = sanitized ? await findExistingContact(db, accountId, sanitized) : null;
  if (existing) {
    await updateExistingContact(db, accountId, existing.id, input, sanitized);
    return { id: existing.id, created: false };
  }

  const { data: created, error } = await db
    .from('contacts')
    .insert({
      account_id: accountId,
      user_id: auditUserId,
      phone: sanitized,
      name: input.name ?? sanitized ?? input.email ?? null,
      email: input.email ?? null,
      company: input.company ?? null,
      external_id: input.external_id ?? null,
      tax_id: input.tax_id ?? null,
      source: input.source ?? null,
      registered_at: input.registered_at ?? null,
    })
    .select('id')
    .single();

  if (error || !created) {
    // Lost a race against a concurrent create — the unique index
    // rejected the duplicate. Re-resolve to the winner.
    if (isUniqueViolation(error)) {
      const racedByExternalId = input.external_id
        ? await findExistingContactByExternalId(db, accountId, input.external_id)
        : null;
      if (racedByExternalId) return { id: racedByExternalId.id, created: false };
      const raced = sanitized ? await findExistingContact(db, accountId, sanitized) : null;
      if (raced) return { id: raced.id, created: false };
    }
    console.error('[api/v1/contacts] create error:', error);
    throw new ContactError('Failed to create contact', 500);
  }

  return { id: created.id, created: true };
}

/**
 * Upsert custom field values for a contact. Field definitions are account-scoped
 * and created lazily so Athena can introduce a new field without a migration.
 * Null values clear the corresponding value.
 */
export async function setContactCustomFields(
  db: SupabaseClient,
  accountId: string,
  auditUserId: string,
  contactId: string,
  values: Record<string, unknown>,
): Promise<void> {
  const entries = Object.entries(values).filter(([name]) => name.trim().length > 0);
  if (entries.length === 0) return;

  const names = entries.map(([name]) => name.trim());
  const { data: definitions, error: definitionsError } = await db
    .from('custom_fields')
    .select('id, field_name')
    .eq('account_id', accountId)
    .in('field_name', names);
  if (definitionsError) throw new ContactError('Failed to read custom fields', 500);

  const definitionByName = new Map(
    (definitions ?? []).map((field) => [field.field_name as string, field.id as string])
  );
  const missing = names.filter((name) => !definitionByName.has(name));
  if (missing.length > 0) {
    const { data: created, error: createError } = await db
      .from('custom_fields')
      .insert(missing.map((field_name) => ({
        account_id: accountId,
        user_id: auditUserId,
        field_name,
        field_type: 'text',
      })))
      .select('id, field_name');
    if (createError) throw new ContactError('Failed to create custom fields', 500);
    for (const field of created ?? []) {
      definitionByName.set(field.field_name as string, field.id as string);
    }
  }

  const updates = entries
    .map(([name, value]) => {
      const customFieldId = definitionByName.get(name.trim());
      if (!customFieldId) return null;
      return {
        contact_id: contactId,
        custom_field_id: customFieldId,
        value: value == null ? null : String(value),
      };
    })
    .filter((row): row is { contact_id: string; custom_field_id: string; value: string | null } => row !== null);

  const { error } = await db
    .from('contact_custom_values')
    .upsert(updates, { onConflict: 'contact_id,custom_field_id' });
  if (error) throw new ContactError('Failed to save custom fields', 500);
}

/**
 * Replace a contact's tags to exactly match `tagNames` (case-
 * insensitive; missing tags are created). A no-op when `tagNames` is
 * undefined — pass `[]` to clear all tags. Reuses `resolveImportTagIds`
 * so API and CSV-import tag handling stay consistent.
 */
export async function setContactTags(
  db: SupabaseClient,
  accountId: string,
  auditUserId: string,
  contactId: string,
  tagNames: string[]
): Promise<void> {
  const { tagIdByKey } = await resolveImportTagIds(db, {
    accountId,
    userId: auditUserId,
    tagNames,
    canCreateTags: true,
  });
  const desired = new Set(tagIdByKey.values());

  // Diff against the current joins rather than delete-all-then-insert:
  // a diff only touches tags that actually change, so a mid-operation
  // failure can never wipe tags that were meant to stay. Every write
  // is error-checked and surfaced as a ContactError (→ 500) instead of
  // being swallowed behind a misleading 200.
  const { data: current, error: readErr } = await db
    .from('contact_tags')
    .select('tag_id')
    .eq('contact_id', contactId);
  if (readErr) {
    throw new ContactError('Failed to read contact tags', 500);
  }
  const existing = new Set(
    (current ?? []).map((r) => r.tag_id as string)
  );

  const toAdd = [...desired].filter((id) => !existing.has(id));
  const toRemove = [...existing].filter((id) => !desired.has(id));

  if (toRemove.length > 0) {
    const { error } = await db
      .from('contact_tags')
      .delete()
      .eq('contact_id', contactId)
      .in('tag_id', toRemove);
    if (error) throw new ContactError('Failed to update contact tags', 500);
  }
  if (toAdd.length > 0) {
    const { error } = await db
      .from('contact_tags')
      .insert(toAdd.map((tag_id) => ({ contact_id: contactId, tag_id })));
    if (error) throw new ContactError('Failed to update contact tags', 500);
  }
}

/** Fetch + serialize a single contact scoped to the account, or null. */
export async function getContactById(
  db: SupabaseClient,
  accountId: string,
  contactId: string
): Promise<ApiContact | null> {
  const { data, error } = await db
    .from('contacts')
    .select(CONTACT_SELECT)
    .eq('id', contactId)
    .eq('account_id', accountId)
    .maybeSingle();
  if (error || !data) return null;
  return serializeContact(data as Record<string, unknown>);
}
