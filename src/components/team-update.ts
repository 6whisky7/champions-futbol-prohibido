"use client";

const teamUpdates = "cfp-team-roster";

export function notifyTeamUpdate(eventId: string) {
  window.dispatchEvent(new Event("cfp-admin-refresh"));
  window.dispatchEvent(new Event("cfp-team-refresh"));
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(teamUpdates);
  channel.postMessage(eventId);
  channel.close();
}

export function listenTeamUpdates(eventId: string, refresh: () => void) {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(teamUpdates);
  channel.onmessage = ({ data }) => { if (data === eventId) refresh(); };
  return () => channel.close();
}
