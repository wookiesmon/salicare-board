import { NextResponse } from "next/server";
import { addDays } from "@/lib/data";
import { parseTaskCommand, todayInSeoul } from "@/lib/slack-parse";
import { admin, env, esc, PHASE_LABEL, shortDate, verifySlackSignature } from "@/lib/server/slack";

// Slack slash command: "/task …". Slack signs each request; unsigned ones are refused.
// Slack waits at most 3 seconds for this answer.
const HELP = [
  "*/task* adds a task to the Salicare launch board. Examples:",
  "• `/task 동일제약 견적 확인 금요일 urgent #P5 #동일제약`",
  "• `/task Book stability chamber 1/5`",
  "• `/task list` shows what's overdue and due in the next 7 days",
  "Dates: `오늘`, `내일`, `모레`, `금요일`, `friday`, `12/28`, `1월5일`, `2027-01-10` (default: a week from today).",
  "Priority: `urgent` / `긴급`, or `low`. Phase: `#P0`–`#P8` (default P0). Labels: `#동일제약`, `#NIENTE`…",
].join("\n");

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySlackSignature(raw, req.headers.get("x-slack-request-timestamp"), req.headers.get("x-slack-signature"))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  if (!env.serviceRoleKey) return reply("The launch board isn't fully set up yet: the database key is missing in Vercel.");

  const form = new URLSearchParams(raw);
  const text = (form.get("text") ?? "").trim();
  const slackUser = form.get("user_name") ?? "someone";
  const db = admin();
  const today = todayInSeoul();

  if (!text || text === "help") return reply(HELP);

  if (text === "list") {
    const { data: tasks } = await db
      .from("tasks")
      .select("title, due, status")
      .eq("workspace_id", env.workspaceId)
      .neq("status", "done")
      .lte("due", addDays(today, 7))
      .order("due");
    if (!tasks?.length) return reply("Nothing overdue or due in the next 7 days. 👍");
    const lines = tasks.map((t) => `${t.due < today ? "🔴" : "•"} ${shortDate(t.due)}  ${esc(t.title)}`);
    return reply(`*Overdue and due in the next 7 days*\n${lines.join("\n")}\n<${env.appUrl}|Open the launch board>`);
  }

  const parsed = parseTaskCommand(text, today);
  if (!parsed.title) return reply("Add a title, e.g. `/task 동일제약 견적 확인 금요일`. Type `/task help` for more.");

  const phaseId = parsed.phaseId ?? "p0";
  const { data: task, error } = await db
    .from("tasks")
    .insert({
      workspace_id: env.workspaceId,
      title: parsed.title,
      phase_id: phaseId,
      priority: parsed.priority,
      due: parsed.due,
      status: "todo",
      notes: `Added from Slack by @${slackUser}.`,
    })
    .select("id")
    .single();
  if (error || !task) return reply(`Couldn't add the task: ${error?.message ?? "unknown error"}.`);

  // Attach labels that exist; mention the ones that don't.
  let labelNote = "";
  if (parsed.labelNames.length) {
    const { data: labels } = await db.from("labels").select("id, name").eq("workspace_id", env.workspaceId);
    const found = (labels ?? []).filter((l) => parsed.labelNames.some((n) => n.toLowerCase() === l.name.toLowerCase()));
    if (found.length) {
      await db.from("task_labels").insert(found.map((l) => ({ workspace_id: env.workspaceId, task_id: task.id, label_id: l.id })));
    }
    const unknown = parsed.labelNames.filter((n) => !found.some((l) => l.name.toLowerCase() === n.toLowerCase()));
    if (found.length) labelNote += ` · ${found.map((l) => esc(l.name)).join(", ")}`;
    if (unknown.length) labelNote += `\n_No label named ${unknown.map((n) => `#${esc(n)}`).join(", ")}: add it in Settings first._`;
  }

  const due = `${shortDate(parsed.due)}${parsed.dueGiven ? "" : " (default: a week from today)"}`;
  const priority = parsed.priority === "p1" ? " · *Urgent*" : parsed.priority === "p3" ? " · Low" : "";
  return NextResponse.json({
    response_type: "in_channel",
    text: `🆕 @${esc(slackUser)} added <${env.appUrl}/list|${esc(parsed.title)}>\n${PHASE_LABEL[phaseId]} · due ${due}${priority}${labelNote}`,
  });
}

function reply(text: string) {
  return NextResponse.json({ response_type: "ephemeral", text });
}
