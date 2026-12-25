import "server-only";
import { addDays, daysBetween } from "@/lib/data";
import { todayInSeoul } from "@/lib/slack-parse";
import { admin, shortDate } from "./slack";

/**
 * The KakaoTalk morning reminder, in Korean, within Kakao's 200-character limit.
 * Overdue and today's tasks come first; titles are trimmed so the counts always fit.
 */
export async function buildKakaoDigest(workspaceId: string): Promise<string | null> {
  const db = admin();
  const today = todayInSeoul();
  const week = addDays(today, 7);
  const [{ data: ws }, { data: tasks }] = await Promise.all([
    db.from("workspaces").select("launch_date").eq("id", workspaceId).single(),
    db.from("tasks").select("title, due").eq("workspace_id", workspaceId).neq("status", "done").lte("due", week).order("due"),
  ]);
  if (!ws || !tasks) return null;

  const dDay = daysBetween(today, ws.launch_date);
  const overdue = tasks.filter((t) => t.due < today);
  const dueToday = tasks.filter((t) => t.due === today);
  const soon = tasks.filter((t) => t.due > today);
  const clip = (s: string, n = 18) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

  const lines = [`☀️ 살리케어 ${shortDate(today)} · 출시 ${dDay >= 0 ? `D-${dDay}` : `D+${-dDay}`}`];
  if (overdue.length) lines.push(`🔴 지연 ${overdue.length}: ${overdue.slice(0, 2).map((t) => clip(t.title)).join(", ")}`);
  if (dueToday.length) lines.push(`🟠 오늘 ${dueToday.length}: ${dueToday.slice(0, 2).map((t) => clip(t.title)).join(", ")}`);
  if (soon.length) lines.push(`🗓 7일 내 ${soon.length}: ${soon.slice(0, 2).map((t) => `${shortDate(t.due)} ${clip(t.title, 14)}`).join(", ")}`);
  if (!overdue.length && !dueToday.length && !soon.length) lines.push("7일 안에 마감되는 작업이 없어요. 👍");

  // Drop task names from the longest line first until it fits, keeping every count.
  let text = lines.join("\n");
  while (text.length > 200 && lines.length > 1) {
    const i = lines.reduce((best, l, idx) => (idx > 0 && l.length > lines[best].length ? idx : best), 1);
    const shorter = lines[i].replace(/:.*$/, "");
    if (shorter === lines[i]) break;
    lines[i] = shorter;
    text = lines.join("\n");
  }
  return text.slice(0, 200);
}
