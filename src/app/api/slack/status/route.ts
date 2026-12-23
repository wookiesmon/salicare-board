import { NextResponse } from "next/server";
import { env } from "@/lib/server/slack";

// Tells the Settings page which parts of the Slack setup are in place. Reveals no values.
export async function GET() {
  return NextResponse.json({
    channel: !!env.webhookUrl && !!env.serviceRoleKey,
    command: !!env.signingSecret && !!env.serviceRoleKey,
    digest: !!env.cronSecret && !!env.webhookUrl && !!env.serviceRoleKey,
    databaseKey: !!env.serviceRoleKey,
  });
}

export const dynamic = "force-dynamic";
