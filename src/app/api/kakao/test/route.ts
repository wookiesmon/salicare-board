import { NextResponse } from "next/server";
import { admin } from "@/lib/server/slack";
import { sendForRow, userFromRequest } from "@/lib/server/kakao";
import { buildKakaoDigest } from "@/lib/server/digest";

// Sends today's reminder to the signed-in user's KakaoTalk right now.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const { data: row } = await admin().from("kakao_tokens").select("*").eq("user_id", user.id).maybeSingle();
  if (!row) return NextResponse.json({ error: "KakaoTalk isn't connected" }, { status: 404 });
  const text = await buildKakaoDigest(row.workspace_id);
  const result = await sendForRow(row, text ?? "살리케어 테스트 메시지입니다.");
  return NextResponse.json({ sent: result.ok, error: result.error });
}
