import { requireApiKey } from '@/lib/auth/api-context';
import { fail, okList, toApiErrorResponse } from '@/lib/api/v1/respond';

/**
 * GET /api/v1/pipelines
 *
 * Returns the account's pipelines with their ordered stages embedded. The
 * account is always resolved from the API key; callers cannot cross tenants.
 */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'deals:read');
    const { data, error } = await ctx.supabase
      .from('pipelines')
      .select('id, name, created_at, pipeline_stages(id, name, position, color, created_at)')
      .eq('account_id', ctx.accountId)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('[api/v1/pipelines] list error:', error);
      return fail('internal', 'Failed to list pipelines', 500);
    }

    const pipelines = (data ?? []).map((pipeline) => ({
      id: pipeline.id,
      name: pipeline.name,
      created_at: pipeline.created_at,
      stages: [...((pipeline.pipeline_stages ?? []) as Array<{
        id: string;
        name: string;
        position: number;
        color: string;
        created_at: string;
      }>)].sort((a, b) => a.position - b.position),
    }));

    return okList(pipelines, null);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
