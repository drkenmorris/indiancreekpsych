// Defense in depth: preview build validation is not a substitute for the
// server's runtime configuration. Never silently fall back to production
// when a preview runtime is missing either explicit public setting.
if (process.env.VERCEL_ENV === "preview") {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
      !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()) {
    throw new Error("Preview requires explicit Supabase configuration at runtime.");
  }
}

export const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://ufyopuunkprfpcprfngk.supabase.co";

export const supabasePublishableKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  "sb_publishable_maYvS_uR0p8kd18I7h_PBg_PkeRBW4t";
