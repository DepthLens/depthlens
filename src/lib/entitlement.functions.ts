import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { FREE, type Membership, type ToolEntitlement } from '@/lib/membership';

/** Server-authoritative paid-tool access. Browser switches never decide entitlement. */
export const getToolEntitlement = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ToolEntitlement> => {
    const [{ data: admin, error: adminError }, { data: membership, error: membershipError }] = await Promise.all([
      context.supabase.rpc('is_admin'),
      context.supabase
        .from('memberships')
        .select('plan,status,starts_at,ends_at,note')
        .eq('user_id', context.userId)
        .maybeSingle(),
    ]);

    if (adminError || membershipError) throw new Error('Membership access is unavailable');
    return {
      isAdmin: admin === true,
      membership: (membership as Membership | null) ?? FREE,
    };
  });
