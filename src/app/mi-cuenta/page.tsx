import { notFound } from "next/navigation";
import { localPilot } from "@/lib/astra";
import { SiteHeader } from "@/components/site-header";
import { Account } from "./account";
export default function Page() {
  if (!localPilot) notFound();
  return (
    <>
      <SiteHeader />
      <Account />
    </>
  );
}
