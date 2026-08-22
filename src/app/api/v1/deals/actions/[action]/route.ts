import { requireApiKey } from '@/lib/auth/api-context';
import { fail, ok, toApiErrorResponse } from '@/lib/api/v1/respond';
import { runAutomationsForTrigger } from '@/lib/automations/engine';

const ACTIONS = ['move', 'win', 'lose', 'restore'] as const;
type DealAction = (typeof ACTIONS)[number];

interface RouteContext {
  params: Promise<{ action: string }>;
}

function isAction(value: string): value is DealAction {
  return (ACTIONS as readonly string[]).includes(value);
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const ctx = await requireApiKey(request, 'deals:write');
    const { action } = await context.params;
    if (!isAction(action)) {
      return fail('not_found', 'Unknown deal action', 404);
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return fail('bad_request', 'Request body must be a JSON object', 400);
    }

    const ids = Array.isArray(body.ids)
      ? body.ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : [];
    if (ids.length === 0) return fail('bad_request', "'ids' must contain at least one deal ID", 400);
    if (ids.length > 500) return fail('bad_request', "'ids' cannot contain more than 500 deals", 400);

    let destinationStageId: string | null = null;
    if (action === 'move') {
      destinationStageId = typeof body.destination_stage_id === 'string'
        ? body.destination_stage_id
        : null;
      if (!destinationStageId) {
        return fail('bad_request', "'destination_stage_id' is required for move", 400);
      }

      const { data: stage } = await ctx.supabase
        .from('pipeline_stages')
        .select('id, pipeline_id, pipelines!inner(account_id)')
        .eq('id', destinationStageId)
        .eq('pipelines.account_id', ctx.accountId)
        .maybeSingle();
      if (!stage) return fail('not_found', 'Destination stage not found in this account', 404);
    }

    const { data: deals, error: loadError } = await ctx.supabase
      .from('deals')
      .select('id, contact_id, pipeline_id, stage_id, status')
      .in('id', ids)
      .eq('account_id', ctx.accountId);
    if (loadError) {
      console.error('[api/v1/deals/actions] load error:', loadError);
      return fail('internal', 'Failed to load deals', 500);
    }

    const byId = new Map((deals ?? []).map((deal) => [deal.id as string, deal]));
    const lossReason = typeof body.loss_reason === 'string' ? body.loss_reason.trim() : null;
    const results: Array<{ id: string; success: boolean; error?: { code: string; message: string } }> = [];

    for (const id of ids) {
      const deal = byId.get(id);
      if (!deal) {
        results.push({ id, success: false, error: { code: 'not_found', message: 'Deal not found in this account' } });
        continue;
      }

      const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (action === 'move') update.stage_id = destinationStageId;
      if (action === 'win') update.status = 'won';
      if (action === 'lose') {
        update.status = 'lost';
        update.loss_reason = lossReason;
      }
      if (action === 'restore') {
        update.status = 'open';
        update.loss_reason = null;
      }

      const { error } = await ctx.supabase
        .from('deals')
        .update(update)
        .eq('id', id)
        .eq('account_id', ctx.accountId);

      if (error) {
        results.push({ id, success: false, error: { code: 'update_failed', message: 'Deal could not be updated' } });
      } else {
        if (action === 'move' && deal.contact_id) {
          void runAutomationsForTrigger({
            accountId: ctx.accountId,
            triggerType: 'deal_stage_changed',
            contactId: deal.contact_id as string,
            context: {
              vars: {
                deal_id: id,
                pipeline_id: deal.pipeline_id,
                previous_stage_id: deal.stage_id,
                stage_id: destinationStageId,
              },
            },
          });
        }
        results.push({ id, success: true });
      }
    }

    return ok({ action, results });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
