import { NextResponse } from "next/server";
import { admin, env, esc, PHASE_LABEL, postToSlack, shortDate, STATUS_LABEL } from "@/lib/server/slack";

// The app calls this after a change it saved. The message is built from the database,
// not from what the browser sends, and only for members of the task's workspace.
type Event =
  | { type: "created"; taskId: string }
  | { type: "status"; taskId: string; from: string }
  | { type: "assigned"; taskId: string }
  | { type: "rescheduled"; taskId: string; from: string; moved: number; launchFrom?: string }
  | { type: "test" };

export async function POST(req: Request) {
  if (!env.webhookUrl || !env.serviceRoleKey) return NextResponse.json({ sent: false, reason: "not_configured" });

  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const db = admin();
  const { data: auth } = await db.auth.getUser(token);
  const user = auth.user;
  if (!user) return NextResponse.json({ error: "Sign in again" }, { status: 401 });

  const event = (await req.json()) as Event;
  const who = await displayName(db, user.id, user.email ?? "someone");

  if (event.type === "test") {
    if (!(await isMember(db, env.workspaceId, user.id))) return NextResponse.json({ error: "Not a member" }, { status: 403 });
    const ok = await postToSlack(`👋 ${esc(who)} connected the Salicare Launch Board to this channel. Task updates and a daily 8 AM digest will appear here.`);
    return NextResponse.json({ sent: ok });
  }

  const { data: task } = await db
    .from("tasks")
    .select("id, workspace_id, title, phase_id, status, due, assignee_id")
    .eq("id", event.taskId)
    .single();
  if (!task) return NextResponse.json({ error: "Task not found" }, { status: 404 });
  if (!(await isMember(db, task.workspace_id, user.id))) return NextResponse.json({ error: "Not a member" }, { status: 403 });

  const link = `<${env.appUrl}/list|${esc(task.title)}>`;
  const meta = `${PHASE_LABEL[task.phase_id] ?? task.phase_id} · due ${shortDate(task.due)}`;
  let text: string;
  switch (event.type) {
    case "created":
      text = `🆕 ${esc(who)} added ${link}\n${meta}`;
      break;
    case "status": {
      const icon = task.status === "done" ? "✅" : task.status === "waiting" ? "⏳" : task.status === "doing" ? "🔧" : "↩️";
      text = `${icon} ${esc(who)} moved ${link} from *${STATUS_LABEL[event.from] ?? event.from}* to *${STATUS_LABEL[task.status]}*\n${meta}`;
      break;
    }
    case "assigned": {
      const to = task.assignee_id ? await displayName(db, task.assignee_id, "a teammate") : "nobody";
      text = `👤 ${esc(who)} assigned ${link} to *${esc(to)}*\n${meta}`;
      break;
    }
    case "rescheduled": {
      text = `📅 ${esc(who)} moved ${link} from ${shortDate(event.from)} to *${shortDate(task.due)}*`;
      if (event.moved > 0) text += `\n${event.moved} later task${event.moved > 1 ? "s" : ""} moved with it.`;
      if (event.launchFrom) {
        const { data: ws } = await db.from("workspaces").select("launch_date").eq("id", task.workspace_id).single();
        if (ws && ws.launch_date !== event.launchFrom) text += `\n🚀 *Launch moved from ${shortDate(event.launchFrom)} to ${shortDate(ws.launch_date)}.*`;
      }
      break;
    }
  }
  const ok = await postToSlack(text);
  return NextResponse.json({ sent: ok });
}

async function isMember(db: ReturnType<typeof admin>, workspaceId: string, userId: string) {
  const { data } = await db.from("workspace_members").select("user_id").eq("workspace_id", workspaceId).eq("user_id", userId).maybeSingle();
  return !!data;
}

async function displayName(db: ReturnType<typeof admin>, userId: string, fallback: string) {
  const { data } = await db.from("profiles").select("display_name, email").eq("id", userId).maybeSingle();
  return data?.display_name || data?.email?.split("@")[0] || fallback.split("@")[0];
}
