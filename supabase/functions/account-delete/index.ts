// Self-service account deletion Edge Function (PRIMO_SPEC.md §3.8 & §17.8).
// Verifies caller session & non-admin status, preflights Auth Admin, anonymizes business/child
// records via anonymize_my_account() (preserving public.profiles), then deletes auth.users as
// the last step so public.profiles cascades cleanly on success.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {
  handleAccountDelete,
  type AccountDeleteAdminClient,
  type AccountDeleteUserClient,
} from './handler.ts';

Deno.serve(async (req: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  return handleAccountDelete(req, {
    isConfigured: Boolean(supabaseUrl && anonKey && serviceRoleKey),
    createUserClient: (authHeader: string) =>
      createClient(supabaseUrl!, anonKey!, {
        global: { headers: { Authorization: authHeader } },
        auth: { autoRefreshToken: false, persistSession: false },
      }) as unknown as AccountDeleteUserClient,
    createAdminClient: () =>
      createClient(supabaseUrl!, serviceRoleKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
      }) as unknown as AccountDeleteAdminClient,
  });
});
