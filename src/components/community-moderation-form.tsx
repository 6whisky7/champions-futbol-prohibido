"use client";

import { useActionState, type ReactNode } from "react";
import { moderateCommunity } from "@/app/admin/community-actions";

export function CommunityModerationForm({ children }: { children: ReactNode }) {
  const [message, action, pending] = useActionState(moderateCommunity, "");
  return <form className="event-form community-moderation" action={action}>
    <fieldset disabled={pending}>{children}</fieldset>
    <p role="status">{pending ? "Guardando…" : message}</p>
  </form>;
}
