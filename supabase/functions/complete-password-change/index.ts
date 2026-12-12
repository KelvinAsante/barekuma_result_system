import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "https://esm.sh/@supabase/supabase-js@2/cors";

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Password change is not configured on the server." }, 500);
  }

  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return jsonResponse({ error: "Sign in before completing the password change." }, 401);

  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userData, error: userError } = await client.auth.getUser(token);
  if (userError || !userData.user) {
    return jsonResponse({ error: "Your session is invalid or has expired. Sign in again." }, 401);
  }
  if (userData.user.app_metadata.must_change_password !== true) {
    return jsonResponse({ error: "No first-login password change is pending." }, 409);
  }

  const { error: updateError } = await client.auth.admin.updateUserById(userData.user.id, {
    app_metadata: { ...userData.user.app_metadata, must_change_password: false },
  });
  if (updateError) {
    console.error("Could not clear the first-login password flag:", updateError.message);
    return jsonResponse({ error: "Your password was updated, but the account setup could not be completed. Try again." }, 500);
  }

  return jsonResponse({ completed: true });
});
