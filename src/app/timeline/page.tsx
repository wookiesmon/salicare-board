"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, daysBetween, formatDate, isOverdue, PHASES, todayISO, type Task } from "@/lib/data";
import { useStore } from "@/lib/store";
import { useTaskPanel } from "@/components/task-panel";
import { PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";

const DAY = 7; // pixels per day
const ROW = 34;
const GROUP = 28;
const HEADER = 44;

type Row = { kind: "group"; label: string } | { kind: "task"; task: Task };

const BAR_TONE: Record<Task["status"], string> = {
  todo: "bg-accent/80",
  doing: "bg-info",
  waiting: "bg-warn",
  done: "bg-ok/60",
};

export default function TimelinePage() {
  const { tasks, deps, launchDate, workspace } = useStore();
  const { openTask } = useTaskPanel();
  const [hideDone, setHideDone] = useState(true);
  const [linkedOnly, setLinkedOnly] = useState(false);
  const today = todayISO();
  const scroller = useRef<HTMLDivElement>(null);

  const linked = useMemo(() => new Set(deps.flatMap((d) => [d.taskId, d.dependsOnId])), [deps]);
  const visible = tasks.filter((t) => (!hideDone || t.status !== "done") && (!linkedOnly || linked.has(t.id)));

  const rows: Row[] = [];
  for (const p of PHASES) {
    const inPhase = visible
      .filter((t) => t.phaseId === p.id)
      .sort((a, b) => (a.startDate ?? a.due).localeCompare(b.startDate ?? b.due) || a.due.localeCompare(b.due));
    if (!inPhase.length) continue;
    rows.push({ kind: "group", label: `${p.code} ${p.name}` });
    inPhase.forEach((task) => rows.push({ kind: "task", task }));
  }

  // Range: a week before the earliest visible start (or today), to two weeks after the last due date.
  const starts = visible.map((t) => t.startDate ?? t.due);
  const ends = visible.map((t) => t.due).concat(launchDate);
  const first = [today, ...starts].sort()[0];
  const last = ends.sort().at(-1) ?? today;
  const rangeStart = addDays(first, -7);
  const totalDays = Math.max(daysBetween(rangeStart, last) + 21, 60);
  const width = totalDays * DAY;
  const x = (iso: string) => daysBetween(rangeStart, iso) * DAY;

  // Row positions, for drawing links between bars.
  const yOf = new Map<string, number>();
  let y = 0;
  for (const r of rows) {
    if (r.kind === "group") y += GROUP;
    else {
      yOf.set(r.task.id, y + ROW / 2);
      y += ROW;
    }
  }
  const height = y;

  const months: { iso: string; label: string }[] = [];
  const weeks: string[] = [];
  for (let i = 0; i <= totalDays; i++) {
    const iso = addDays(rangeStart, i);
    const d = new Date(iso + "T00:00:00");
    if (d.getDate() === 1 || i === 0) months.push({ iso, label: d.toLocaleDateString(undefined, { month: "short", year: "numeric" }) });
    if (d.getDay() === 1) weeks.push(iso);
  }

  // Open scrolled so today sits near the left edge, with two weeks of context before it.
  const todayX = x(addDays(today, -14));
  const hasRows = rows.length > 0;
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = Math.max(0, todayX);
  }, [todayX, hasRows]);

  const byId = new Map(tasks.map((t) => [t.id, t]));
  const arrows = deps
    .map((d) => ({ from: byId.get(d.dependsOnId), to: byId.get(d.taskId) }))
    .filter((a): a is { from: Task; to: Task } => !!a.from && !!a.to && yOf.has(a.from.id) && yOf.has(a.to.id));

  return (
    <>
      <PageHeader title="Timeline" subtitle={`Launch ${formatDate(launchDate)} · arrows show what each task waits for`}>
        <label className="flex items-center gap-2 text-sm text-muted">
          <input id="tl-hide-done" type="checkbox" className="accent-[var(--accent)]" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />
          Hide done
        </label>
        <label className="flex items-center gap-2 text-sm text-muted">
          <input id="tl-linked" type="checkbox" className="accent-[var(--accent)]" checked={linkedOnly} onChange={(e) => setLinkedOnly(e.target.checked)} />
          Linked tasks only
        </label>
      </PageHeader>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <Legend className="bg-accent/80" label="To do" />
        <Legend className="bg-info" label="In progress" />
        <Legend className="bg-warn" label="Waiting on vendor" />
        <Legend className="bg-ok/60" label="Done" />
        <span className="flex items-center gap-1.5"><span className="h-3 w-0.5 bg-bad" />Today</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rotate-45 bg-fg" />Launch</span>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">No tasks to show. Turn off a filter above.</p>
      ) : (
        <div ref={scroller} className="overflow-x-auto rounded-xl border border-line bg-surface">
          <div className="flex [--label-w:9rem] md:[--label-w:17rem]" style={{ width: `calc(var(--label-w) + ${width}px)` }}>
            {/* Task names, pinned while the chart scrolls */}
            <div className="sticky left-0 z-10 shrink-0 border-r border-line bg-surface" style={{ width: "var(--label-w)" }}>
              <div style={{ height: HEADER }} className="border-b border-line" />
              {rows.map((r, i) =>
                r.kind === "group" ? (
                  <div key={i} style={{ height: GROUP }} className="flex items-end bg-sunk px-3 pb-1 font-mono text-[10.5px] tracking-wider text-muted uppercase">
                    <span className="truncate">{r.label}</span>
                  </div>
                ) : (
                  <button
                    key={r.task.id}
                    onClick={() => openTask(r.task.id)}
                    style={{ height: ROW }}
                    className={cn("flex w-full items-center px-3 text-left text-xs hover:text-accent", r.task.status === "done" && "text-muted line-through")}
                    title={r.task.title}
                  >
                    <span className="truncate">{r.task.title}</span>
                  </button>
                ),
              )}
            </div>

            {/* Chart */}
            <div className="relative shrink-0" style={{ width, height: HEADER + height }}>
              {/* Month labels and week grid */}
              <div className="absolute inset-x-0 top-0 border-b border-line" style={{ height: HEADER }}>
                {months.map((m) => (
                  <span key={m.iso} className="absolute top-1.5 text-xs font-semibold whitespace-nowrap" style={{ left: x(m.iso) + 4 }}>{m.label}</span>
                ))}
                {weeks.map((w) => (
                  <span key={w} className="absolute bottom-1 font-mono text-[10px] text-muted" style={{ left: x(w) + 2 }}>{new Date(w + "T00:00:00").getDate()}</span>
                ))}
              </div>
              {weeks.map((w) => (
                <div key={w} className="absolute bottom-0 w-px bg-line/70" style={{ left: x(w), top: HEADER }} />
              ))}

              {/* Phase bands */}
              {(() => {
                let yy = HEADER;
                return rows.map((r, i) => {
                  const top = yy;
                  yy += r.kind === "group" ? GROUP : ROW;
                  return r.kind === "group" ? <div key={i} className="absolute inset-x-0 bg-sunk/70" style={{ top, height: GROUP }} /> : null;
                });
              })()}

              {/* Today and launch lines */}
              <div className="absolute bottom-0 z-[1] w-0.5 bg-bad" style={{ left: x(today), top: HEADER - 6 }} title={`Today ${formatDate(today)}`} />
              <div className="absolute bottom-0 z-[1] w-px border-l border-dashed border-fg/60" style={{ left: x(launchDate) + DAY / 2, top: HEADER }} />

              {/* Links between bars */}
              <svg className="pointer-events-none absolute left-0 z-[2] overflow-visible" style={{ top: HEADER }} width={width} height={height} aria-hidden>
                <defs>
                  <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                    <path d="M0,0 L8,4 L0,8 z" fill="var(--muted)" />
                  </marker>
                </defs>
                {arrows.map(({ from, to }) => {
                  const x1 = x(from.due) + DAY;
                  const y1 = yOf.get(from.id)!;
                  const x2 = x(to.startDate ?? to.due);
                  const y2 = yOf.get(to.id)!;
                  const mid = Math.max(x1 + 6, Math.min(x2 - 6, x1 + 12));
                  return (
                    <path
                      key={`${from.id}-${to.id}`}
                      d={`M${x1},${y1} H${mid} V${y2} H${x2}`}
                      fill="none"
                      stroke="var(--muted)"
                      strokeWidth="1.25"
                      markerEnd="url(#arrow)"
                    />
                  );
                })}
              </svg>

              {/* Bars */}
              {(() => {
                let yy = HEADER;
                return rows.map((r) => {
                  const top = yy;
                  yy += r.kind === "group" ? GROUP : ROW;
                  if (r.kind === "group") return null;
                  const t = r.task;
                  const isLaunch = t.id === workspace.launchTaskId;
                  const late = isOverdue(t, today);
                  if (!t.startDate || isLaunch) {
                    return (
                      <button
                        key={t.id}
                        onClick={() => openTask(t.id)}
                        title={`${t.title} · ${formatDate(t.due)}`}
                        className={cn("absolute z-[3] rotate-45 rounded-[2px]", isLaunch ? "size-3.5 bg-fg" : cn("size-2.5", BAR_TONE[t.status]), late && "ring-2 ring-bad")}
                        style={{ left: x(t.due) + DAY / 2 - (isLaunch ? 7 : 5), top: top + ROW / 2 - (isLaunch ? 7 : 5) }}
                        aria-label={`${t.title}, due ${formatDate(t.due)}`}
                      />
                    );
                  }
                  const left = x(t.startDate);
                  const w = Math.max((daysBetween(t.startDate, t.due) + 1) * DAY, DAY);
                  return (
                    <button
                      key={t.id}
                      onClick={() => openTask(t.id)}
                      title={`${t.title} · ${formatDate(t.startDate)} – ${formatDate(t.due)}`}
                      className={cn("absolute z-[3] h-4 rounded-full", BAR_TONE[t.status], late && "ring-2 ring-bad")}
                      style={{ left, width: w, top: top + ROW / 2 - 8 }}
                      aria-label={`${t.title}, ${formatDate(t.startDate)} to ${formatDate(t.due)}`}
                    />
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}
      <p className="text-xs text-muted">Tasks with no start date show as a small diamond on their due date. Add a start date in the task panel to draw a bar.</p>
    </>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn("h-2.5 w-5 rounded-full", className)} />
      {label}
    </span>
  );
}
