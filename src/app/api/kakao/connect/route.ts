import { NextResponse } from "next/server";
import { admin, env } from "@/lib/server/slack";
import { authorizeUrl, kakaoConfigured, signState, userFromRequest } from "@/lib/server/kakao";

// Starts the Kakao login for the signed-in app user. The browser then goes to the returned URL.
export async function POST(req: Request) {
  if (!kakaoConfigured()) return NextResponse.json({ error: "KakaoTalk isn't set up in Vercel yet" }, { status: 503 });
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const { data } = await admin()
    .from("workspace_members").select("user_id").eq("workspace_id", env.workspaceId).eq("user_id", user.id).maybeSingle();
  if (!data) return NextResponse.json({ error: "Not a member of the Salicare workspace" }, { status: 403 });
  return NextResponse.json({ url: authorizeUrl(signState(user.id, env.workspaceId)) });
}
