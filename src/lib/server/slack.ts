import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Server-side settings, set in Vercel → Project → Settings → Environment Variables.
// The service-role key bypasses row-level security, so it must never reach the browser.
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://mxqwlvgxlhfgablavprr.supabase.co",
  serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  webhookUrl: process.env.SLACK_WEBHOOK_URL ?? "",
  signingSecret: process.env.SLACK_SIGNING_SECRET ?? "",
  cronSecret: process.env.CRON_SECRET ?? "",
  workspaceId: process.env.SALICARE_WORKSPACE_ID ?? "50633d49-8887-49f9-9c8b-5ce9c5bfb1f8",
  appUrl: (process.env.APP_URL ?? "https://salicare-board.vercel.app").replace(/\/$/, ""),
};

export function admin(): SupabaseClient {
  if (!env.serviceRoleKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  return createClient(env.supabaseUrl, env.serviceRoleKey, { auth: { persistSession: false } });
}

/** Posts a message to the configured channel. Returns false when Slack isn't set up or refuses. */
export async function postToSlack(text: string, blocks?: unknown[]): Promise<boolean> {
  if (!env.webhookUrl) return false;
  const res = await fetch(env.webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(blocks ? { text, blocks } : { text }),
  });
  return res.ok;
}

/** Checks Slack's request signature (https://api.slack.com/authentication/verifying-requests-from-slack). */
export function verifySlackSignature(rawBody: string, timestamp: string | null, signature: string | null): boolean {
  if (!env.signingSecret || !timestamp || !signature) return false;
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > 60 * 5) return false;
  const expected = "v0=" + createHmac("sha256", env.signingSecret).update(`v0:${timestamp}:${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Slack mrkdwn needs &, < and > escaped in user text. */
export function esc(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function shortDate(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${m}/${d}`;
}

export const STATUS_LABEL: Record<string, string> = {
  todo: "To do",
  doing: "In progress",
  waiting: "Waiting on vendor",
  done: "Done",
};

export const PHASE_LABEL: Record<string, string> = {
  p0: "P0 Strategy & brand",
  p1: "P1 Formulation",
  p2: "P2 Testing",
  p3: "P3 Regulatory & claims",
  p4: "P4 Packaging",
  p5: "P5 Supply & costing",
  p6: "P6 Channels",
  p7: "P7 Marketing launch",
  p8: "P8 Post-launch",
};
