import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { accountsEnabled } from "@/lib/astra";
import { sign } from "@/lib/astra-server";
import { getSupabaseConfig } from "@/lib/supabase/config";
const fail = () => new Response(null, { status: 400 });
function storage(token?: string) {
  const { url, publishableKey } = getSupabaseConfig();
  return createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: token ? { Authorization: token } : {} },
  });
}
export async function POST(req: Request) {
  const bearer = req.headers.get("Authorization"),
    length = Number(req.headers.get("content-length"));
  if (!accountsEnabled || !bearer || !(length > 0 && length <= 2097152))
    return fail();
  const client = storage(bearer);
  if (!(await client.auth.getUser(bearer.replace(/^Bearer /, ""))).data.user)
    return fail();
  try {
    const input = sharp(await req.arrayBuffer(), {
      limitInputPixels: 12000000,
      failOn: "error",
    });
    const meta = await input.metadata();
    if (
      !["jpeg", "png", "webp"].includes(meta.format) ||
      "image/" + meta.format !== req.headers.get("content-type") ||
      (meta.pages ?? 1) > 1
    )
      return fail();
    const out = await input
      .rotate()
      .resize(256, 256)
      .webp({ quality: 82 })
      .toBuffer();
    const path = randomUUID() + ".webp",
      bucket = client.storage.from("astra6");
    const { data } = await bucket.upload(path, out, {
      contentType: "image/webp",
      cacheControl: "0",
    });
    if (!data) return fail();
    const { error } = await client.rpc("astra_photo", {
      path,
      signature: sign("photo:" + data.id),
    });
    if (error) {
      await bucket.remove([path]);
      return fail();
    }
    return Response.json({ ok: true });
  } catch {
    return fail();
  }
}
export async function GET(req: Request) {
  if (!accountsEnabled) return fail();
  const obj = new URL(req.url).searchParams.get("id");
  const client = storage();
  const { data } = await client.rpc("astra_path", { obj });
  if (!data) return fail();
  const file = await client.storage.from("astra6").download(data);
  return file.data
    ? new Response(file.data, {
        headers: {
          "Content-Type": "image/webp",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      })
    : fail();
}
