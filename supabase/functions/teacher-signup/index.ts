import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "https://esm.sh/@supabase/supabase-js@2/cors";

type AssignmentChoice = { class_id: string; subject_id: string };
type SignupPayload = {
  email?: unknown;
  password?: unknown;
  full_name?: unknown;
  staff_id?: unknown;
  gender?: unknown;
  phone?: unknown;
  academic_year_id?: unknown;
  assignments?: unknown;
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function removeSignup(client: ReturnType<typeof createClient>, userId: string) {
  const assignmentResult = await client.from("teacher_assignments").delete().eq("teacher_id", userId);
  const detailsResult = await client.from("teacher_details").delete().eq("profile_id", userId);
  const userResult = await client.auth.admin.deleteUser(userId);
  return assignmentResult.error ?? detailsResult.error ?? userResult.error;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Teacher registration is not configured on the server." }, 500);
  }

  let payload: SignupPayload;
  try {
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return jsonResponse({ error: "Provide the required teacher registration details." }, 400);
    }
    payload = body as SignupPayload;
  } catch {
    return jsonResponse({ error: "The request body must be valid JSON." }, 400);
  }

  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  const fullName = typeof payload.full_name === "string" ? payload.full_name.trim() : "";
  const staffId = typeof payload.staff_id === "string" ? payload.staff_id.trim() : "";
  const phone = typeof payload.phone === "string" ? payload.phone.trim() : "";
  const gender = payload.gender === "female" || payload.gender === "male" ? payload.gender : null;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return jsonResponse({ error: "Enter a valid email address." }, 400);
  }
  if (password.length < 8 || password.length > 72) {
    return jsonResponse({ error: "Choose a password between 8 and 72 characters." }, 400);
  }
  if (!fullName || fullName.length > 120) {
    return jsonResponse({ error: "Enter your name (up to 120 characters)." }, 400);
  }
  if (!staffId || staffId.length > 40) {
    return jsonResponse({ error: "Enter your staff ID (up to 40 characters)." }, 400);
  }
  if (phone.length > 30) {
    return jsonResponse({ error: "The phone number must be 30 characters or fewer." }, 400);
  }
  if (gender == null) {
    return jsonResponse({ error: "Choose Female or Male." }, 400);
  }
  if (!isUuid(payload.academic_year_id)) {
    return jsonResponse({ error: "The active academic year changed. Reload the form and try again." }, 409);
  }
  if (!Array.isArray(payload.assignments) || payload.assignments.length === 0 || payload.assignments.length > 27) {
    return jsonResponse({ error: "Choose at least one available class and subject combination." }, 400);
  }
  const assignments: AssignmentChoice[] = [];
  for (const choice of payload.assignments) {
    if (typeof choice !== "object" || choice === null || Array.isArray(choice)) {
      return jsonResponse({ error: "One or more class and subject selections are invalid." }, 400);
    }
    const candidate = choice as Record<string, unknown>;
    if (!isUuid(candidate.class_id) || !isUuid(candidate.subject_id)) {
      return jsonResponse({ error: "One or more class and subject selections are invalid." }, 400);
    }
    assignments.push({ class_id: candidate.class_id, subject_id: candidate.subject_id });
  }
  const uniqueAssignments = new Map(assignments.map((choice) => [`${choice.class_id}:${choice.subject_id}`, choice]));
  if (uniqueAssignments.size !== assignments.length) {
    return jsonResponse({ error: "Remove duplicate class and subject selections." }, 400);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: activeYear, error: yearError } = await adminClient
    .from("academic_years")
    .select("id")
    .eq("is_active", true)
    .maybeSingle();
  if (yearError) return jsonResponse({ error: "Could not check the active academic year." }, 500);
  if (!activeYear || activeYear.id !== payload.academic_year_id) {
    return jsonResponse({ error: "The active academic year changed. Reload the form and try again." }, 409);
  }

  const classIds = [...new Set(assignments.map((choice) => choice.class_id))];
  const subjectIds = [...new Set(assignments.map((choice) => choice.subject_id))];
  const [classesResult, subjectsResult, existingAssignmentsResult] = await Promise.all([
    adminClient.from("classes").select("id").in("id", classIds).eq("is_active", true),
    adminClient.from("subjects").select("id").in("id", subjectIds).eq("is_active", true),
    adminClient
      .from("teacher_assignments")
      .select("class_id, subject_id")
      .eq("academic_year_id", activeYear.id)
      .in("class_id", classIds)
      .in("subject_id", subjectIds),
  ]);
  if (classesResult.error || subjectsResult.error || existingAssignmentsResult.error) {
    return jsonResponse({ error: "Could not verify the selected classes and subjects." }, 500);
  }
  if (classesResult.data?.length !== classIds.length || subjectsResult.data?.length !== subjectIds.length) {
    return jsonResponse({ error: "One or more selected classes or subjects are no longer active. Reload and try again." }, 409);
  }

  const requestedKeys = new Set(assignments.map((choice) => `${choice.class_id}:${choice.subject_id}`));
  const unavailable = (existingAssignmentsResult.data ?? []).some((choice) =>
    requestedKeys.has(`${choice.class_id}:${choice.subject_id}`),
  );
  if (unavailable) {
    return jsonResponse({ error: "A selected class and subject was just assigned to another teacher. Reload the form and choose available combinations." }, 409);
  }

  const { data: signupData, error: signupError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName, teacher_registration_pending: true },
  });
  if (signupError || !signupData.user) {
    const message = signupError?.message.toLowerCase() ?? "";
    if (message.includes("already") || message.includes("registered") || message.includes("exists")) {
      return jsonResponse({ error: "An account with this email already exists." }, 409);
    }
    return jsonResponse({ error: signupError?.message ?? "Could not create your sign-in account." }, 400);
  }

  const teacherId = signupData.user.id;
  const { error: profileError } = await adminClient.from("profiles").update({
    email,
    full_name: fullName,
    role: "teacher",
    is_active: false,
  }).eq("id", teacherId);
  if (profileError) {
    const cleanupError = await removeSignup(adminClient, teacherId);
    if (cleanupError) console.error("Teacher signup cleanup failed after profile error:", cleanupError.message);
    return jsonResponse({ error: "Could not finish setting up your pending teacher account." }, 500);
  }

  const { data: teacherDetails, error: detailsError } = await adminClient.from("teacher_details").insert({
    profile_id: teacherId,
    staff_id: staffId,
    gender,
    phone: phone || null,
  }).select("staff_id").single();
  if (detailsError || !teacherDetails) {
    const cleanupError = await removeSignup(adminClient, teacherId);
    if (cleanupError) console.error("Teacher signup cleanup failed after details error:", cleanupError.message);
    if (detailsError?.code === "23505") {
      return jsonResponse({ error: "That staff ID is already in use. Check it and try again." }, 409);
    }
    return jsonResponse({
      error: "Could not save your teacher details.",
    }, 400);
  }

  const { error: assignmentsError } = await adminClient.from("teacher_assignments").insert(
    assignments.map((choice) => ({
      teacher_id: teacherId,
      class_id: choice.class_id,
      subject_id: choice.subject_id,
      academic_year_id: activeYear.id,
    })),
  );
  if (assignmentsError) {
    const cleanupError = await removeSignup(adminClient, teacherId);
    if (cleanupError) console.error("Teacher signup cleanup failed after assignment error:", cleanupError.message);
    if (assignmentsError.code === "23505") {
      return jsonResponse({ error: "A selected class and subject was just assigned to another teacher. Reload and choose available combinations." }, 409);
    }
    return jsonResponse({ error: "Could not save the selected teaching assignments." }, 400);
  }

  const { error: auditError } = await adminClient.from("audit_logs").insert({
    user_id: teacherId,
    action: "TEACHER_REGISTRATION_SUBMITTED",
    entity_type: "Teacher",
    entity_id: teacherId,
    details: { academic_year_id: activeYear.id, assignment_count: assignments.length },
  });
  if (auditError) {
    const cleanupError = await removeSignup(adminClient, teacherId);
    if (cleanupError) console.error("Teacher signup cleanup failed after audit error:", cleanupError.message);
    return jsonResponse({ error: "Could not record your registration. Please try again." }, 500);
  }

  return jsonResponse({
    submitted: true,
    staff_id: teacherDetails.staff_id,
  }, 201);
});
