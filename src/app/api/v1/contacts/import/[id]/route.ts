import { requireApiKey } from '@/lib/auth/api-context';
import { fail, ok, toApiErrorResponse } from '@/lib/api/v1/respond';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireApiKey(request, 'contacts:read');
    const { id } = await params;
    const { data, error } = await ctx.supabase
      .from('integration_sync_jobs')
      .select('id, provider, operation, status, total_items, processed_items, created_items, updated_items, failed_items, error_summary, started_at, completed_at, created_at, updated_at')
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .eq('provider', 'athena')
      .maybeSingle();
    if (error) {
      console.error('[api/v1/contacts/import] status error:', error);
      return fail('internal', 'Failed to load import job', 500);
    }
    if (!data) return fail('not_found', 'Import job not found', 404);
    return ok(data);
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
