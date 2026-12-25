import { NextResponse } from "next/server";
import { admin } from "@/lib/server/slack";
import { userFromRequest } from "@/lib/server/kakao";

// Stops the reminder: forgets this user's Kakao login.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  await admin().from("kakao_tokens").delete().eq("user_id", user.id);
  return NextResponse.json({ disconnected: true });
}
