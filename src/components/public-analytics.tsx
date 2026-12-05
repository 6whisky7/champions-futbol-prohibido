"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";
import { usePathname, useSearchParams } from "next/navigation";
import { analyticsPageUrl, isPublicAnalyticsPath } from "@/lib/public-analytics-path";

function beforeSend(event: BeforeSendEvent): BeforeSendEvent | null {
  if (event.type !== "pageview" || window.location.search || !isPublicAnalyticsPath(window.location.pathname)) return null;
  const url = analyticsPageUrl(event.url, window.location.origin, document.referrer);
  return url ? { ...event, url } : null;
}

export function PublicAnalytics() {
  const path = usePathname();
  const query = useSearchParams();
  return isPublicAnalyticsPath(path) && !query?.size ? <Analytics mode="production" beforeSend={beforeSend} /> : null;
}
