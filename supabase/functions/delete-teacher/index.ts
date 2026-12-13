import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "https://esm.sh/@supabase/supabase-js@2/cors";

type DeleteTeacherPayload = { teacher_id?: unknown };

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Teacher deletion is not configured on the server." }, 500);
  }

  const authorization = request.headers.get("Authorization");
  const token = authorization?.replace(/^Bearer\s+/i, "");
  if (!token) return jsonResponse({ error: "Sign in as an administrator to delete a teacher." }, 401);

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userData, error: userError } = await adminClient.auth.getUser(token);
  if (userError || !userData.user) {
    return jsonResponse({ error: "Your session is invalid or has expired. Sign in again." }, 401);
  }

  const { data: adminProfile, error: profileError } = await adminClient
    .from("profiles")
    .select("role, is_active")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (profileError) return jsonResponse({ error: "Could not verify the administrator account." }, 500);
  if (!adminProfile || adminProfile.role !== "admin" || !adminProfile.is_active) {
    return jsonResponse({ error: "Only an active administrator can delete a teacher." }, 403);
  }

  let payload: DeleteTeacherPayload;
  try {
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return jsonResponse({ error: "Provide a teacher account to delete." }, 400);
    }
    payload = body as DeleteTeacherPayload;
  } catch {
    return jsonResponse({ error: "The request body must be valid JSON." }, 400);
  }

  if (!isUuid(payload.teacher_id)) {
    return jsonResponse({ error: "The selected teacher is invalid." }, 400);
  }

  const { data: deletion, error: deletionError } = await adminClient.rpc("delete_teacher_records", {
    p_teacher_id: payload.teacher_id,
    p_actor_id: userData.user.id,
  });
  if (deletionError || !deletion) {
    const status = deletionError?.code === "42501" ? 403 : deletionError?.code === "22023" ? 404 : 400;
    return jsonResponse({ error: deletionError?.message ?? "Could not remove the teacher's records." }, status);
  }

  const { error: authDeleteError } = await adminClient.auth.admin.deleteUser(payload.teacher_id);
  if (authDeleteError) {
    console.error("Teacher account deletion failed after records were removed:", authDeleteError.message);
    return jsonResponse({
      error: "The teacher's results and assignments were removed, but their sign-in account could not be deleted. Retry deleting this teacher to finish.",
    }, 500);
  }

  return jsonResponse({ deleted: true, ...deletion });
});
