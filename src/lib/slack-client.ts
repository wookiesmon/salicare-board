import { supabase } from "./supabase";

export type SlackEvent =
  | { type: "created"; taskId: string }
  | { type: "status"; taskId: string; from: string }
  | { type: "assigned"; taskId: string }
  | { type: "rescheduled"; taskId: string; from: string; moved: number; launchFrom?: string }
  | { type: "test" };

/** Tells the server to post an update to Slack. Never blocks or breaks the app if Slack is off. */
export async function notifySlack(event: SlackEvent): Promise<{ sent: boolean; error?: string }> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return { sent: false, error: "Not signed in" };
    const res = await fetch("/api/slack/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(event),
    });
    const body = (await res.json().catch(() => ({}))) as { sent?: boolean; error?: string; reason?: string };
    return { sent: !!body.sent, error: body.error ?? body.reason };
  } catch (e) {
    return { sent: false, error: e instanceof Error ? e.message : "network error" };
  }
}
