import { NextResponse } from "next/server";
import { admin } from "@/lib/server/slack";
import { kakaoConfigured, userFromRequest } from "@/lib/server/kakao";

// Whether KakaoTalk is set up, and whether this user is connected. Never returns tokens.
export async function GET(req: Request) {
  if (!kakaoConfigured()) return NextResponse.json({ configured: false, connected: false });
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ configured: true, connected: false });
  const { data } = await admin().from("kakao_tokens").select("last_sent_at, last_error").eq("user_id", user.id).maybeSingle();
  return NextResponse.json({
    configured: true,
    connected: !!data,
    lastSentAt: data?.last_sent_at ?? null,
    lastError: data?.last_error ?? null,
  });
}

export const dynamic = "force-dynamic";
