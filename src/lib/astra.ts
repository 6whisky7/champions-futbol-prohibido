export const localPilot =
  process.env.NEXT_PUBLIC_CFP_PILOT === "local6" &&
  process.env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:58621";
