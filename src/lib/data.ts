export type Status = "todo" | "doing" | "waiting" | "done";
export type Priority = "p1" | "p2" | "p3";

export type Phase = {
  id: string;
  code: string;
  name: string;
};

export type Task = {
  id: string;
  title: string;
  phaseId: string;
  status: Status;
  priority: Priority;
  /** ISO date, yyyy-mm-dd */
  due: string;
  /** Optional start, for the timeline. A task without one shows as a single-day mark. */
  startDate?: string;
  notes?: string;
  docUrl?: string;
  assigneeId?: string;
};

export const LABEL_COLORS = ["teal", "blue", "amber", "red", "violet", "pink", "green", "slate"] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];
export type Label = { id: string; name: string; color: LabelColor };
export type TaskLabel = { taskId: string; labelId: string };

export type Member = { userId: string; email: string; displayName?: string; role: "owner" | "member" };

export function memberName(m: Member | undefined): string {
  if (!m) return "Unassigned";
  return m.displayName || m.email.split("@")[0];
}

export function initials(m: Member | undefined): string {
  const name = memberName(m);
  return name.slice(0, 2).toUpperCase();
}

/** Labels suggested for a Salicare workspace: partners first, then topics. */
export const SUGGESTED_LABELS: { name: string; color: LabelColor }[] = [
  { name: "동일제약", color: "teal" },
  { name: "유길삼", color: "amber" },
  { name: "NIENTE", color: "violet" },
  { name: "튜브·캡", color: "blue" },
  { name: "식약처", color: "red" },
  { name: "마케팅", color: "pink" },
  { name: "법무·세무", color: "slate" },
];

export type ViewFilters = {
  status?: "open" | "all" | Status;
  phaseId?: string;
  labelId?: string;
  /** "me", "none" (unassigned) or a member's user id */
  assignee?: string;
  due?: "overdue" | "week" | "month";
  q?: string;
};

export type SavedView = { id: string; name: string; filters: ViewFilters };

export function applyFilters(
  tasks: Task[],
  f: ViewFilters,
  ctx: { taskLabels: TaskLabel[]; meId: string; today?: string },
): Task[] {
  const today = ctx.today ?? todayISO();
  const status = f.status ?? "open";
  const q = f.q?.trim().toLowerCase();
  const labelled = f.labelId ? new Set(ctx.taskLabels.filter((x) => x.labelId === f.labelId).map((x) => x.taskId)) : null;
  return tasks.filter((t) => {
    if (status === "open" ? t.status === "done" : status !== "all" && t.status !== status) return false;
    if (f.phaseId && t.phaseId !== f.phaseId) return false;
    if (labelled && !labelled.has(t.id)) return false;
    if (f.assignee === "me" && t.assigneeId !== ctx.meId) return false;
    if (f.assignee === "none" && t.assigneeId) return false;
    if (f.assignee && f.assignee !== "me" && f.assignee !== "none" && t.assigneeId !== f.assignee) return false;
    if (f.due === "overdue" && !(t.status !== "done" && t.due < today)) return false;
    if (f.due === "week" && t.due > addDays(today, 7)) return false;
    if (f.due === "month" && t.due > addDays(today, 31)) return false;
    if (q && !t.title.toLowerCase().includes(q) && !t.notes?.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** `taskId` cannot start until `dependsOnId` is finished. */
export type Dependency = { taskId: string; dependsOnId: string };

export function blockersOf(taskId: string, deps: Dependency[], tasks: Task[]): Task[] {
  const ids = new Set(deps.filter((d) => d.taskId === taskId).map((d) => d.dependsOnId));
  return tasks.filter((t) => ids.has(t.id));
}

export function dependentsOf(taskId: string, deps: Dependency[], tasks: Task[]): Task[] {
  const ids = new Set(deps.filter((d) => d.dependsOnId === taskId).map((d) => d.taskId));
  return tasks.filter((t) => ids.has(t.id));
}

/** True while any blocker of the task is not done. */
export function isBlocked(taskId: string, deps: Dependency[], tasks: Task[]): boolean {
  return blockersOf(taskId, deps, tasks).some((t) => t.status !== "done");
}

export const STATUSES: { id: Status; label: string }[] = [
  { id: "todo", label: "To do" },
  { id: "doing", label: "In progress" },
  { id: "waiting", label: "Waiting on vendor" },
  { id: "done", label: "Done" },
];

export const PRIORITY_LABEL: Record<Priority, string> = {
  p1: "Urgent",
  p2: "Normal",
  p3: "Low",
};

export const PHASES: Phase[] = [
  { id: "p0", code: "P0", name: "Strategy & brand" },
  { id: "p1", code: "P1", name: "Formulation" },
  { id: "p2", code: "P2", name: "Testing" },
  { id: "p3", code: "P3", name: "Regulatory & claims" },
  { id: "p4", code: "P4", name: "Packaging" },
  { id: "p5", code: "P5", name: "Supply & costing" },
  { id: "p6", code: "P6", name: "Channels" },
  { id: "p7", code: "P7", name: "Marketing launch" },
  { id: "p8", code: "P8", name: "Post-launch" },
];

export const DEFAULT_LAUNCH_DATE = "2027-04-01";

/**
 * The toothpaste launch template. `daysBefore` counts back from launch day;
 * negative values fall after launch.
 */
const TEMPLATE: [phaseId: string, title: string, daysBefore: number, priority: Priority][] = [
  ["p0", "Define positioning, target customer and hero claim", 170, "p1"],
  ["p0", "Competitor teardown: price per oz, claims, packaging", 165, "p2"],
  ["p0", "Trademark and domain check for \"Salicare\"", 160, "p1"],
  ["p0", "Brand identity: logo, palette, voice", 140, "p2"],
  ["p0", "Confirm fluoride-free formula and cosmetic-only claims", 158, "p1"],
  ["p1", "Write product brief: actives, flavour, abrasiveness, SLS-free", 150, "p1"],
  ["p1", "Send RFQ to 3–5 contract manufacturers", 145, "p1"],
  ["p1", "Sign NDA and quality agreement with manufacturer", 130, "p2"],
  ["p1", "Review lab samples (rounds v1–vN)", 115, "p1"],
  ["p1", "Lock final formula, INCI list and spec sheet", 105, "p1"],
  ["p2", "Start accelerated + real-time stability testing", 100, "p1"],
  ["p2", "Tube compatibility test", 95, "p2"],
  ["p2", "Preservative efficacy and microbial tests", 90, "p2"],
  ["p2", "Consumer in-use panel", 75, "p3"],
  ["p3", "Claims review: keep to cosmetic claims (no anticavity, whitening-as-drug or gum disease claims)", 80, "p1"],
  ["p3", "MoCRA: confirm manufacturer's FDA facility registration", 75, "p1"],
  ["p3", "MoCRA: submit cosmetic product listing to FDA", 50, "p1"],
  ["p3", "Safety substantiation file (ingredient safety, stability, micro results)", 60, "p1"],
  ["p3", "Cosmetic label review: INCI ingredients, net quantity, distributor, adverse-event contact", 65, "p1"],
  ["p3", "Build marketing claims substantiation file (FTC)", 55, "p2"],
  ["p3", "Product liability insurance", 45, "p2"],
  ["p4", "Choose tube (laminate / mono-material) and carton", 110, "p2"],
  ["p4", "Dielines and artwork", 90, "p1"],
  ["p4", "GS1 barcodes for each SKU", 80, "p2"],
  ["p4", "Proof rounds and final approval", 60, "p1"],
  ["p5", "Bill of materials and cost of goods model", 100, "p2"],
  ["p5", "Place purchase order and pay deposit", 55, "p1"],
  ["p5", "QC release specs and Certificate of Analysis review", 25, "p1"],
  ["p5", "3PL / Amazon FBA logistics plan", 35, "p2"],
  ["p6", "Shopify store and product page", 40, "p2"],
  ["p6", "Amazon Brand Registry and listing", 30, "p2"],
  ["p6", "Product photography and content", 35, "p3"],
  ["p7", "Pre-launch waitlist and email sequence", 45, "p2"],
  ["p7", "Dentist and influencer seeding", 20, "p2"],
  ["p7", "Launch-day campaign and paid ads", 0, "p1"],
  ["p8", "Set reorder points and inventory alerts", -14, "p2"],
  ["p8", "Monitor reviews; report serious adverse events to FDA within 15 days (MoCRA)", -30, "p2"],
];

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + days);
  return toISO(d);
}

export function toISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function todayISO(): string {
  return toISO(new Date());
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = new Date(fromIso + "T00:00:00").getTime();
  const b = new Date(toIso + "T00:00:00").getTime();
  return Math.round((b - a) / 86_400_000);
}

/** Builds the fluoride-free (cosmetic) starter task list, marking tasks already past due as done. */
export function buildTemplate(launchDate: string): Task[] {
  const today = todayISO();
  return TEMPLATE.map(([phaseId, title, daysBefore, priority]) => {
    const due = addDays(launchDate, -daysBefore);
    const past = due < today;
    return {
      id: crypto.randomUUID(),
      title,
      phaseId,
      priority,
      due,
      status: past ? "done" : "todo",
    };
  });
}

export function phaseOf(id: string): Phase {
  return PHASES.find((p) => p.id === id) ?? PHASES[0];
}

export function isOverdue(t: Task, today = todayISO()): boolean {
  return t.status !== "done" && t.due < today;
}

export function formatDate(iso: string): string {
  return new Date(iso + "T00:00:00").toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
