import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "https://esm.sh/@supabase/supabase-js@2/cors";

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function removeCreatedTeacher(
  client: ReturnType<typeof createClient>,
  teacherId: string,
) {
  const detailsResult = await client.from("teacher_details").delete().eq("profile_id", teacherId);
  const userResult = await client.auth.admin.deleteUser(teacherId);
  return detailsResult.error ?? userResult.error;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Teacher account creation is not configured on the server." }, 500);
  }

  const authorization = request.headers.get("Authorization");
  const token = authorization?.replace(/^Bearer\s+/i, "");
  if (!token) return jsonResponse({ error: "Sign in as an administrator to create teacher accounts." }, 401);

  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userData, error: userError } = await client.auth.getUser(token);
  if (userError || !userData.user) {
    return jsonResponse({ error: "Your session is invalid or has expired. Sign in again." }, 401);
  }

  const { data: adminProfile, error: profileError } = await client
    .from("profiles")
    .select("role, is_active")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (profileError) {
    return jsonResponse({ error: "Could not verify the administrator account." }, 500);
  }
  if (!adminProfile || adminProfile.role !== "admin" || !adminProfile.is_active) {
    return jsonResponse({ error: "Only an active administrator can create teacher accounts." }, 403);
  }

  let payload: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return jsonResponse({ error: "Provide teacher account details." }, 400);
    }
    payload = body as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "The request body must be valid JSON." }, 400);
  }

  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const fullName = typeof payload.full_name === "string" ? payload.full_name.trim() : "";
  const staffId = typeof payload.staff_id === "string" ? payload.staff_id.trim() : "";
  const phone = typeof payload.phone === "string" ? payload.phone.trim() : "";
  const gender = payload.gender === "female" || payload.gender === "male" || payload.gender === "other"
    ? payload.gender
    : null;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return jsonResponse({ error: "Enter a valid teacher email address." }, 400);
  }
  if (!fullName || fullName.length > 120) {
    return jsonResponse({ error: "Enter the teacher’s name (up to 120 characters)." }, 400);
  }
  if (!staffId || staffId.length > 40) {
    return jsonResponse({ error: "Enter a staff ID (up to 40 characters)." }, 400);
  }
  if (phone.length > 30) {
    return jsonResponse({ error: "The phone number must be 30 characters or fewer." }, 400);
  }
  if (payload.gender != null && gender == null) {
    return jsonResponse({ error: "Choose a valid gender or leave it blank." }, 400);
  }

  const randomBytes = new Uint8Array(24);
  crypto.getRandomValues(randomBytes);
  const randomSuffix = Array.from(randomBytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const temporaryPassword = `School!${randomSuffix}a1`;
  const { data: createdUserData, error: createError } = await client.auth.admin.createUser({
    email,
    password: temporaryPassword,
    email_confirm: true,
    user_metadata: { full_name: fullName },
    app_metadata: { must_change_password: true },
  });
  const createdUser = createdUserData.user;
  if (createError || !createdUser) {
    const message = createError?.message.toLowerCase() ?? "";
    if (message.includes("already") || message.includes("registered") || message.includes("exists")) {
      return jsonResponse({ error: "An account with this email already exists." }, 409);
    }
    return jsonResponse({ error: "Could not create the teacher’s sign-in account." }, 400);
  }

  const { error: saveProfileError } = await client.from("profiles").upsert({
    id: createdUser.id,
    email,
    full_name: fullName,
    role: "teacher",
    is_active: true,
  }, { onConflict: "id" });
  if (saveProfileError) {
    const cleanupError = await removeCreatedTeacher(client, createdUser.id);
    if (cleanupError) console.error("Teacher cleanup failed after profile error:", cleanupError.message);
    return jsonResponse({ error: "Could not finish setting up the teacher profile." }, 500);
  }

  const { error: saveDetailsError } = await client.from("teacher_details").insert({
    profile_id: createdUser.id,
    staff_id: staffId,
    gender,
    phone: phone || null,
  });
  if (saveDetailsError) {
    const cleanupError = await removeCreatedTeacher(client, createdUser.id);
    if (cleanupError) console.error("Teacher cleanup failed after staff details error:", cleanupError.message);
    return jsonResponse({
      error: saveDetailsError.code === "23505"
        ? "That staff ID is already in use."
        : "Could not save teacher staff details.",
    }, 400);
  }

  const { error: auditError } = await client.from("audit_logs").insert({
    user_id: userData.user.id,
    action: "TEACHER_CREATED",
    entity_type: "Teacher",
    entity_id: createdUser.id,
    details: { email, staff_id: staffId },
  });
  if (auditError) {
    const cleanupError = await removeCreatedTeacher(client, createdUser.id);
    if (cleanupError) console.error("Teacher cleanup failed after audit error:", cleanupError.message);
    return jsonResponse({ error: "Could not record the teacher account creation." }, 500);
  }

  return jsonResponse({
    teacher: { id: createdUser.id, email, full_name: fullName, staff_id: staffId },
    temporaryPassword,
  }, 201);
});
