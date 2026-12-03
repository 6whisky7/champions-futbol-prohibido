import { Suspense } from "react";
import { readAdminWorkspace } from "@/lib/admin-workspace";
import { AdminShell } from "@/components/admin-shell";
export default async function PanelLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { events } = await readAdminWorkspace();
  const menu = events.map(({ id, name, status, registration_status, is_test, management_bucket, public_visibility }) =>
    ({ id, name, status, registration_status, is_test, management_bucket, public_visibility }));
  return (
    <Suspense fallback={<p className="admin-loading" role="status">Cargando administración…</p>}>
      <AdminShell events={menu} isolatedTest={!process.env.VERCEL && process.env.CFP_TEST_ENVIRONMENT === "1"}>{children}</AdminShell>
    </Suspense>
  );
}
