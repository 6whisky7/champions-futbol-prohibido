import { PrivateSession } from "@/components/private-session";
import "./admin-workspace.css";

export const metadata = { robots: { index: false, follow: false } };
export default function AdminLayout({ children }: { children: React.ReactNode }) { return <><PrivateSession/>{children}</>; }
