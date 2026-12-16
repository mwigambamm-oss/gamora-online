import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase-server";

const ADMIN_EMAIL = "officialgamoraonline@gmail.com";

export async function getVerifiedAdmin() {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  const user = data.user;
  if (error || !user || user.email?.trim().toLowerCase() !== ADMIN_EMAIL) {
    return null;
  }
  return user;
}

export async function isVerifiedAdmin() {
  return Boolean(await getVerifiedAdmin());
}
