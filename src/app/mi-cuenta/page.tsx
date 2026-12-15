import { notFound } from "next/navigation";
import { accountsEnabled } from "@/lib/astra";
import { SiteHeader } from "@/components/site-header";
import { Account } from "./account";
export default function Page() {
  if (!accountsEnabled) notFound();
  return (
    <>
      <SiteHeader />
      <Account />
    </>
  );
}
