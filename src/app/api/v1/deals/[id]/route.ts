import { requireApiKey } from '@/lib/auth/api-context';
import { fail, ok, toApiErrorResponse } from '@/lib/api/v1/respond';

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

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const ctx = await requireApiKey(request, 'deals:read');
    const { id } = await context.params;
    const { data, error } = await ctx.supabase
      .from('deals')
      .select(DEAL_SELECT)
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .maybeSingle();

    if (error) {
      console.error('[api/v1/deals/:id] get error:', error);
      return fail('internal', 'Failed to get deal', 500);
    }
    if (!data) return fail('not_found', 'Deal not found in this account', 404);
    return ok(serializeDeal(data as Record<string, unknown>));
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const ctx = await requireApiKey(request, 'deals:write');
    const { id } = await context.params;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return fail('bad_request', 'Request body must be a JSON object', 400);
    }

    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.title === 'string') update.title = body.title.trim();
    if (typeof body.value === 'number' && Number.isFinite(body.value)) update.value = body.value;
    if (typeof body.external_id === 'string') update.external_id = body.external_id.trim() || null;

    if (Object.keys(update).length === 1) {
      return fail('bad_request', "At least one of 'title', 'value' or 'external_id' is required", 400);
    }

    const { data, error } = await ctx.supabase
      .from('deals')
      .update(update)
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .select(DEAL_SELECT)
      .maybeSingle();

    if (error) {
      if (error.code === '23505') return fail('conflict', 'external_id already belongs to another deal', 409);
      console.error('[api/v1/deals/:id] patch error:', error);
      return fail('internal', 'Failed to update deal', 500);
    }
    if (!data) return fail('not_found', 'Deal not found in this account', 404);
    return ok(serializeDeal(data as Record<string, unknown>));
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
