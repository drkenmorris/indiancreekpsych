// Defense in depth: preview build validation is not a substitute for the
// server's runtime configuration. Never silently fall back to production
// when a preview runtime is missing either explicit public setting.
if (process.env.VERCEL_ENV === "preview") {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
      !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()) {
    throw new Error("Preview requires explicit Supabase configuration at runtime.");
  }

  // Recheck the selected project at runtime as well as at build time.
  // A changed runtime variable must not point this hosted preview at production.
  let previewUrl;
  try {
    previewUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
  } catch {
    throw new Error("Preview Supabase runtime URL is invalid.");
  }
  if (previewUrl.protocol !== "https:" || previewUrl.username || previewUrl.password ||
      previewUrl.port || previewUrl.pathname !== "/" || previewUrl.search || previewUrl.hash ||
      !/^[a-z0-9]{20}\.supabase\.co$/.test(previewUrl.hostname) ||
      previewUrl.hostname === "ufyopuunkprfpcprfngk.supabase.co") {
    throw new Error("Preview runtime requires a distinct Supabase project.");
  }
  if (process.env.VERCEL_GIT_COMMIT_REF === "integration/emr-prototype-production-reconcile-20261109" &&
      previewUrl.hostname !== "xvxccovlvbtfunxxlksu.supabase.co") {
    throw new Error("EMR acceptance runtime must use the owner-approved isolated project.");
  }
}

export const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://ufyopuunkprfpcprfngk.supabase.co";

export const supabasePublishableKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  "sb_publishable_maYvS_uR0p8kd18I7h_PBg_PkeRBW4t";
