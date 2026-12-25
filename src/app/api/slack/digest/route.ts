import { NextResponse } from "next/server";
import { addDays, daysBetween } from "@/lib/data";
import { todayInSeoul } from "@/lib/slack-parse";
import { admin, env, esc, postToSlack, shortDate } from "@/lib/server/slack";
import { kakaoConfigured, sendForRow } from "@/lib/server/kakao";
import { buildKakaoDigest } from "@/lib/server/digest";

// Daily digest, run by Vercel Cron (vercel.json) at 23:00 UTC, which is 08:00 in Korea.
// Posts to Slack (if set up) and sends each connected person a KakaoTalk reminder (if set up).
// Vercel sends "Authorization: Bearer <CRON_SECRET>"; anything else is refused.
export async function GET(req: Request) {
  if (!env.cronSecret || req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!env.serviceRoleKey) return NextResponse.json({ sent: false, reason: "not_configured" });

  const kakao = await sendKakaoReminders();
  if (!env.webhookUrl) return NextResponse.json({ sent: false, reason: "slack_not_configured", kakao });

  const db = admin();
  const today = todayInSeoul();
  const week = addDays(today, 7);
  const [{ data: ws }, { data: tasks }, { data: profiles }] = await Promise.all([
    db.from("workspaces").select("name, launch_date").eq("id", env.workspaceId).single(),
    db.from("tasks").select("title, status, due, assignee_id").eq("workspace_id", env.workspaceId).neq("status", "done").order("due"),
    db.from("profiles").select("id, display_name, email"),
  ]);
  if (!ws || !tasks) return NextResponse.json({ error: "Workspace not found" }, { status: 404 });

  const names = new Map((profiles ?? []).map((p) => [p.id, p.display_name || p.email.split("@")[0]]));
  const line = (t: { title: string; due: string; assignee_id: string | null }) =>
    `• ${shortDate(t.due)}  ${esc(t.title)}${t.assignee_id && names.get(t.assignee_id) ? `  _(${esc(names.get(t.assignee_id)!)})_` : ""}`;

  const overdue = tasks.filter((t) => t.due < today);
  const dueToday = tasks.filter((t) => t.due === today);
  const thisWeek = tasks.filter((t) => t.due > today && t.due <= week);
  const waiting = tasks.filter((t) => t.status === "waiting");
  const dDay = daysBetween(today, ws.launch_date);

  const sections: string[] = [
    `*☀️ Salicare daily digest · ${shortDate(today)}*\n🚀 Launch ${shortDate(ws.launch_date)} · *${dDay >= 0 ? `D-${dDay}` : `D+${-dDay}`}* · ${tasks.length} open tasks`,
  ];
  if (overdue.length) sections.push(`*🔴 Overdue (${overdue.length})*\n${overdue.slice(0, 10).map(line).join("\n")}`);
  if (dueToday.length) sections.push(`*🟠 Due today (${dueToday.length})*\n${dueToday.map(line).join("\n")}`);
  if (thisWeek.length) sections.push(`*🗓 Next 7 days (${thisWeek.length})*\n${thisWeek.slice(0, 10).map(line).join("\n")}`);
  if (waiting.length) sections.push(`*⏳ Waiting on vendors (${waiting.length})*\n${waiting.slice(0, 8).map(line).join("\n")}`);
  if (!overdue.length && !dueToday.length && !thisWeek.length) sections.push("Nothing due in the next 7 days. 👍");
  sections.push(`<${env.appUrl}|Open the launch board>`);

  const text = sections.join("\n\n");
  const ok = await postToSlack(text, [{ type: "section", text: { type: "mrkdwn", text: text.slice(0, 2900) } }]);
  return NextResponse.json({ sent: ok, kakao });
}

async function sendKakaoReminders() {
  if (!kakaoConfigured()) return { sent: 0, failed: 0 };
  const { data: rows } = await admin().from("kakao_tokens").select("*");
  let sent = 0;
  const failures: string[] = [];
  for (const row of rows ?? []) {
    const text = await buildKakaoDigest(row.workspace_id);
    if (!text) continue;
    const result = await sendForRow(row, text);
    if (result.ok) sent++;
    else failures.push(result.error ?? "unknown error");
  }
  // A failed renewal means the person must reconnect; say so where the team will see it.
  if (failures.length && env.webhookUrl) {
    await postToSlack(
      `⚠️ The KakaoTalk morning reminder couldn't be sent (${esc(failures[0])}). Reconnect it in <${env.appUrl}/settings#kakao|Settings → KakaoTalk>.`,
    );
  }
  return { sent, failed: failures.length };
}
