// Shared testable handler for account-delete Edge Function (PRIMO_SPEC.md §3.8 & §17.8).
// Kept free of Deno-only globals so both Deno runtime and Vitest can exercise it directly.

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export interface AccountDeleteUserClient {
  auth: {
    getUser: () => Promise<{ data: { user: { id: string } | null }; error: { message: string } | null }>;
  };
  rpc: (fn: string) => Promise<{ error: { message: string } | null }>;
}

export interface AccountDeleteAdminClient {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        maybeSingle: () => Promise<{
          data: { is_admin?: boolean } | null;
          error: { message: string } | null;
        }>;
      };
    };
  };
  auth: {
    admin: {
      getUserById: (uid: string) => Promise<{
        data: { user: { id: string } | null } | null;
        error: { message: string } | null;
      }>;
      deleteUser: (uid: string) => Promise<{ error: { message: string } | null }>;
    };
  };
}

export interface AccountDeleteDeps {
  createUserClient: (authHeader: string) => AccountDeleteUserClient;
  createAdminClient: () => AccountDeleteAdminClient;
  isConfigured: boolean;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export async function handleAccountDelete(req: Request, deps: AccountDeleteDeps): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !deps.isConfigured) {
    return jsonResponse({ error: 'Unauthorized or misconfigured' }, 401);
  }

  const userClient = deps.createUserClient(authHeader);
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData.user) {
    return jsonResponse({ error: 'Invalid session' }, 401);
  }

  const userId = userData.user.id;
  const admin = deps.createAdminClient();

  // Block platform admins from self-deleting before any writes occur.
  const { data: profileRow, error: profileErr } = await admin
    .from('profiles')
    .select('is_admin')
    .eq('id', userId)
    .maybeSingle();

  if (profileErr) {
    return jsonResponse({ error: profileErr.message }, 500);
  }
  if (profileRow?.is_admin === true) {
    return jsonResponse({ error: 'admin_cannot_self_delete' }, 403);
  }

  // Preflight Auth Admin access before anonymizing any business/child records so
  // a misconfigured service-role key or unreachable Auth Admin fails with zero side effects.
  const { data: adminUser, error: lookupErr } = await admin.auth.admin.getUserById(userId);
  if (lookupErr || !adminUser?.user) {
    return jsonResponse({ error: lookupErr?.message ?? 'Auth user lookup failed' }, 500);
  }

  // Anonymize business/child records without deleting public.profiles.
  const { error: anonErr } = await userClient.rpc('anonymize_my_account');
  if (anonErr) {
    return jsonResponse({ error: anonErr.message }, 500);
  }

  // Last step: delete the auth user. public.profiles disappears via ON DELETE CASCADE.
  // If this fails, both auth.users and public.profiles remain intact and we return an error.
  const { error: delErr } = await admin.auth.admin.deleteUser(userId);
  if (delErr) {
    return jsonResponse({ error: delErr.message }, 500);
  }

  return jsonResponse({ ok: true }, 200);
}
