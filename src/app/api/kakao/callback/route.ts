import { NextResponse } from "next/server";
import { env } from "@/lib/server/slack";
import { exchangeCode, saveTokens, sendToMe, verifyState } from "@/lib/server/kakao";

// Kakao sends the browser back here after login. We swap the one-time code for tokens,
// save them, send a welcome message, and return to Settings with the result.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (result: string) => NextResponse.redirect(`${env.appUrl}/settings?kakao=${result}#kakao`);
  if (url.searchParams.get("error")) return back(url.searchParams.get("error") === "access_denied" ? "denied" : "error");

  const who = verifyState(url.searchParams.get("state"));
  const code = url.searchParams.get("code");
  if (!who || !code) return back("expired");
  try {
    const tokens = await exchangeCode(code);
    await saveTokens(who.userId, who.workspaceId, tokens);
    await sendToMe(tokens.access_token, "✅ 살리케어 런치 보드와 연결되었습니다. 매일 오전 8시에 오늘 할 일과 지연된 작업을 보내드릴게요.");
    return back("connected");
  } catch (e) {
    console.error("Kakao connect failed", e);
    return back("error");
  }
}
