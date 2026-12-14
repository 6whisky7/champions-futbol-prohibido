"use server";
import {accountsEnabled} from "@/lib/astra";
import {gate,sign} from "@/lib/astra-server";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { rosterSettings, type ApplicationPayload } from "@/lib/applications";
import { teamContactNoticeVersion } from "@/lib/team-contact-notice";
import { applicationResponse, uncertainMessage, validateApplication, type ApplicationResponse } from "@/lib/application-validation";
export async function submitApplication(e:string,p:ApplicationPayload,k:string,waiting:boolean,acceptance?:{accepted:boolean;version:string;requirements?:boolean;contactVersion?:string}): Promise<ApplicationResponse> {
  if (acceptance?.accepted !== true || !/^[A-Za-z0-9._-]{1,64}$/.test(acceptance.version)) return {error:"Lee y acepta el aviso de privacidad vigente antes de enviar."};
  if (acceptance.requirements !== true) return {error:"Confirma que revisaste la plantilla y los requisitos vigentes."};
  if (acceptance.contactVersion !== undefined && acceptance.contactVersion !== teamContactNoticeVersion) {
    return {error:"La autorización de contacto cambió. Revisa el aviso antes de enviar."};
  }
  if (!/^[a-f0-9-]{36}$/i.test(e) || !/^[a-f0-9-]{36}$/i.test(k) || typeof waiting!=="boolean") return {error:"Solicitud inválida."};
  const secret=process.env.CFP_SUBMISSION_HMAC_KEY;
  if (!secret || secret.length<32) return {error:"La recepción de solicitudes está pendiente de configuración."};
  const h=await headers();
  // Vercel overwrites this header. Never accept a client-provided fingerprint.
  const ip=(h.get(process.env.VERCEL==="1"?"x-vercel-forwarded-for":"x-forwarded-for")??"").split(",")[0].trim();
  if (!isIP(ip)) return {error:"No se pudo validar la conexión. Conserva tus datos y reintenta."};
  if (!p || typeof p !== "object" || Array.isArray(p)) return {error:"Solicitud inválida."};
  const bindings:Record<string,string>={}
  if(!accountsEnabled&&Array.isArray(p.members)&&p.members.some(m=>m?.binding))return {error:'Opción no disponible.'}
  if(Array.isArray(p.members)) {
    p={...p,members:p.members.map((m,i)=>{
      if(!m?.binding) return m
      bindings[i]=m.binding
      const stub="cfp_"+sign(k+":"+i).slice(0,14)
      return {roblox:stub,tiktok:stub,number:m.number}
    })}
  }
  const mixed=Object.keys(bindings).length>0
  if(mixed&&(!accountsEnabled||acceptance.contactVersion||Object.values(bindings).some(v=>!/^[-a-f0-9]{36}$/.test(v))))return {error:"Revisa las plazas vinculadas."}
  const raw_payload=JSON.stringify(p);
  if (Buffer.byteLength(raw_payload)>6000) return {error:"Revisa la longitud de los datos."};
  // Same canonical comparisons as SQL; the original JSON remains signed and stored unchanged.
  const c=await createClient();
  const event = await c.rpc("cfp_public_event", { e });
  if (event.error) return { error: uncertainMessage, uncertain: true };
  if (!event.data) return { error: "Las inscripciones están cerradas." };
  const issues=validateApplication(p,{strictSpaces:false,roster:rosterSettings(event.data.competition_setup)});
  if(issues.length) return {error:"Revisa los campos indicados antes de enviar.",issues};
  const issued=Math.floor(Date.now()/1000);
  const client_digest=createHmac("sha256",secret).update("client\n"+new Date().toISOString().slice(0,10)+"\n"+ip).digest("hex");
  const policy_version=acceptance.version;
  const message=[e.toLowerCase(),k.toLowerCase(),String(issued),client_digest,waiting?"1":"0",raw_payload,policy_version].join("\n");
  const proof=createHmac("sha256",secret).update(message).digest("hex");
  const submission={e,k,raw_payload,waiting,issued,client_digest,policy_version,proof};
  if(mixed){
    const receipt=sign("receipt:"+e+":"+k)
    const response=await gate("submit",{...submission,bindings,secret:receipt})
    if(response.invalid)return {error:"La referencia venció o está repetida. Vuelve a buscar al jugador."}
    const output=applicationResponse(response)
    if(output.result)output.result.secret=receipt
    return output
  }
  const {data,error}=acceptance.contactVersion
    ? await c.rpc("cfp_submit_application_contact", {
        ...submission, contact_version: acceptance.contactVersion,
        contact_proof: createHmac("sha256",secret).update(acceptance.contactVersion+"\n"+proof).digest("hex"),
      })
    : await c.rpc("cfp_submit_application_secure", submission);
  if(error) return {error:uncertainMessage,uncertain:true};
  return applicationResponse(data);
}
