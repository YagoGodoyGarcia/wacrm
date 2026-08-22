import { requireApiKey } from '@/lib/auth/api-context';
import { fail, ok, okList, toApiErrorResponse } from '@/lib/api/v1/respond';
import { resolveAuditUserId } from '@/lib/api/v1/contacts';

const DEAL_SELECT = `
  id, account_id, user_id, pipeline_id, stage_id, contact_id,
  conversation_id, assigned_to, title, value, currency, notes,
  expected_close_date, status, external_id, loss_reason, created_at, updated_at
`;

function serializeDeal(row: Record<string, unknown>) {
  return {
    id: row.id,
    contact_id: row.contact_id,
    pipeline_id: row.pipeline_id,
    stage_id: row.stage_id,
    conversation_id: row.conversation_id ?? null,
    assigned_to: row.assigned_to ?? null,
    title: row.title,
    value: Number(row.value ?? 0),
    currency: row.currency ?? 'BRL',
    status: row.status === 'active' ? 'open' : row.status,
    external_id: row.external_id ?? null,
    loss_reason: row.loss_reason ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function resolveStage(
  supabase: Awaited<ReturnType<typeof requireApiKey>>['supabase'],
  accountId: string,
  pipelineId: string | null,
  stageId: string | null,
) {
  if (stageId) {
    const { data } = await supabase
      .from('pipeline_stages')
      .select('id, pipeline_id, pipelines!inner(account_id)')
      .eq('id', stageId)
      .eq('pipelines.account_id', accountId)
      .maybeSingle();
    return data ? { stageId: data.id, pipelineId: data.pipeline_id } : null;
  }

  if (!pipelineId) return null;
  const { data } = await supabase
    .from('pipeline_stages')
    .select('id, pipeline_id')
    .eq('pipeline_id', pipelineId)
    .eq('position', 0)
    .maybeSingle();
  return data ? { stageId: data.id, pipelineId: data.pipeline_id } : null;
}

export async function GET(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'deals:read');
    const url = new URL(request.url);
    let query = ctx.supabase
      .from('deals')
      .select(DEAL_SELECT)
      .eq('account_id', ctx.accountId)
      .order('created_at', { ascending: false });

    for (const [key, column] of [
      ['contact_id', 'contact_id'],
      ['pipeline_id', 'pipeline_id'],
      ['stage_id', 'stage_id'],
      ['status', 'status'],
    ] as const) {
      const value = url.searchParams.get(key);
      if (value) query = query.eq(column, value === 'active' ? 'open' : value);
    }

    const { data, error } = await query;
    if (error) {
      console.error('[api/v1/deals] list error:', error);
      return fail('internal', 'Failed to list deals', 500);
    }
    return okList((data ?? []).map((row) => serializeDeal(row as Record<string, unknown>)), null);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'deals:write');
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return fail('bad_request', 'Request body must be a JSON object', 400);
    }

    const contactId = typeof body.contact_id === 'string' ? body.contact_id : null;
    if (!contactId) return fail('bad_request', "'contact_id' is required", 400);

    const { data: contact } = await ctx.supabase
      .from('contacts')
      .select('id')
      .eq('id', contactId)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (!contact) return fail('not_found', 'Contact not found in this account', 404);

    const pipelineId = typeof body.pipeline_id === 'string' ? body.pipeline_id : null;
    const stageId = typeof body.stage_id === 'string' ? body.stage_id : null;
    const resolved = await resolveStage(ctx.supabase, ctx.accountId, pipelineId, stageId);
    if (!resolved) return fail('bad_request', 'A valid pipeline_id or stage_id is required', 400);

    const externalId = typeof body.external_id === 'string' && body.external_id.trim()
      ? body.external_id.trim()
      : null;
    const auditUserId = await resolveAuditUserId(ctx.supabase, ctx.accountId);
    const values = {
      account_id: ctx.accountId,
      pipeline_id: resolved.pipelineId,
      stage_id: resolved.stageId,
      contact_id: contactId,
      title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : 'Rifa sem título',
      value: typeof body.value === 'number' && Number.isFinite(body.value) ? body.value : 0,
      currency: 'BRL',
      external_id: externalId,
      status: 'open',
      user_id: auditUserId,
    };

    let row;
    let error;
    let created = true;
    if (externalId) {
      const existing = await ctx.supabase
        .from('deals')
        .select('id')
        .eq('account_id', ctx.accountId)
        .eq('external_id', externalId)
        .maybeSingle();
      if (existing.data?.id) {
        const updated = await ctx.supabase
          .from('deals')
          .update({ ...values, user_id: undefined })
          .eq('id', existing.data.id)
          .eq('account_id', ctx.accountId)
          .select(DEAL_SELECT)
          .single();
        row = updated.data;
        error = updated.error;
        created = false;
      }
    }

    if (!row && !error) {
      const inserted = await ctx.supabase
        .from('deals')
        .insert(values)
        .select(DEAL_SELECT)
        .single();
      row = inserted.data;
      error = inserted.error;
    }

    if (error || !row) {
      console.error('[api/v1/deals] write error:', error);
      return fail('internal', 'Failed to save deal', 500);
    }
    return ok({ ...serializeDeal(row as Record<string, unknown>), created }, created ? 201 : 200);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
