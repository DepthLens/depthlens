import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useProfile } from '@/hooks/use-profile';
import { getToolEntitlement } from '@/lib/entitlement.functions';
import { FREE, type ToolEntitlement } from '@/lib/membership';

const LOCKED: ToolEntitlement = { isAdmin: false, membership: FREE };

/** Keep server-checked access fresh; a suspension revokes paid tools without a reload. */
export function useToolEntitlement(initial: ToolEntitlement): ToolEntitlement {
  const userId = useProfile()?.id;
  const [current, setCurrent] = useState(initial);

  useEffect(() => { setCurrent(initial); }, [initial]);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const next = await getToolEntitlement();
        if (active) setCurrent(next);
      } catch {
        // Fail closed when the authoritative membership cannot be checked.
        if (active) setCurrent(LOCKED);
      } finally {
        refreshing = false;
      }
    };

    const channel = supabase
      .channel(`membership-entitlement-${userId}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'memberships', filter: `user_id=eq.${userId}` },
        () => { void refresh(); },
      )
      .subscribe();
    const timer = window.setInterval(() => { void refresh(); }, 30_000);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  return current;
}
