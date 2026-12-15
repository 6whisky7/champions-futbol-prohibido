import {localPilot} from "@/lib/astra";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
export async function GET(request: NextRequest) {
  // Next can normalize loopback IPs to localhost. Keep PKCE cookies on the initiating host.
  function finish(path:string){
    return localPilot ? new Response(null,{status:303,headers:{Location:path,"Cache-Control":"no-store"}})
                      : NextResponse.redirect(new URL(path, request.url));
  }
  const code = request.nextUrl.searchParams.get("code");
  if (code) {
    const client = await createClient();
    const { error } = await client.auth.exchangeCodeForSession(code);
    if (!error) {
      const owner = await client.rpc("cfp_is_owner");
      // A transient role lookup failure follows the existing owner gate, which rechecks access.
      if (owner.error || owner.data === true)
        return finish("/admin");
      // LIVE independently verifies the user and lists only explicitly assigned events.
      return finish("/live");
    }
  }
  return finish("/admin/acceso?estado=enlace-invalido");
}
