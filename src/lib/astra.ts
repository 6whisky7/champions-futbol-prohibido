export const localPilot =
  process.env.NEXT_PUBLIC_CFP_PILOT === "local6" &&
  ["http://127.0.0.1:58621", "http://127.0.0.1:58921"].includes(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  );

// Production modules remain off until the compatible database is in place.
const approvedProject =
  process.env.NEXT_PUBLIC_SUPABASE_URL ===
  "https://cvenqmszdmhqaeokzbnz.supabase.co";
export const accountsEnabled = localPilot ||
  (approvedProject && process.env.NEXT_PUBLIC_CFP_ACCOUNTS === "v1");
export const postersEnabled = localPilot
  ? process.env.NEXT_PUBLIC_CFP_POSTERS === "local78"
  : accountsEnabled && process.env.NEXT_PUBLIC_CFP_POSTERS === "v1";
export const trophyV4 = (localPilot || approvedProject) &&
  process.env.NEXT_PUBLIC_CFP_TROPHY === "v04";
