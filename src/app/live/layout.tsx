import { PrivateSession } from "@/components/private-session";

export default function LiveLayout({ children }: { children: React.ReactNode }) {
  return <><PrivateSession />{children}</>;
}
