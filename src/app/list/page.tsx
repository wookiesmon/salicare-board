"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Bookmark, ExternalLink, Plus, Trash2, X } from "lucide-react";
import { applyFilters, formatDate, memberName, PHASES, STATUSES, type ViewFilters } from "@/lib/data";
import { useStore } from "@/lib/store";
import { useTaskPanel } from "@/components/task-panel";
import { Avatar, buttonClass, ghostButtonClass, inputClass, OverduePill, PageHeader, PriorityPill, StatusPill, TaskLabels } from "@/components/ui";
import { cn } from "@/lib/utils";

export default function ListPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
      <ListView />
    </Suspense>
  );
}

const EMPTY: ViewFilters = { status: "open" };

function ListView() {
  const { tasks, updateTask, labels, taskLabels, members, session, views, saveView, updateView, deleteView } = useStore();
  const { openTask, openNew } = useTaskPanel();
  const router = useRouter();
  const viewId = useSearchParams().get("view");
  const view = views.find((v) => v.id === viewId);

  const [filters, setFilters] = useState<ViewFilters>(EMPTY);
  const [naming, setNaming] = useState(false);
  const [viewName, setViewName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Opening a saved view loads its filters; leaving it goes back to the default.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync filters to the chosen view
    setFilters(view ? { ...EMPTY, ...view.filters } : EMPTY);
    setConfirmDelete(false);
  }, [view]);

  const set = <K extends keyof ViewFilters>(k: K, v: ViewFilters[K]) => setFilters((f) => ({ ...f, [k]: v || undefined }));
  const filtered = applyFilters(tasks, filters, { taskLabels, meId: session.user.id });
  const changed = view ? JSON.stringify({ ...EMPTY, ...view.filters }) !== JSON.stringify(filters) : JSON.stringify(filters) !== JSON.stringify(EMPTY);

  async function save() {
    if (!viewName.trim()) return;
    const v = await saveView(viewName, filters);
    setNaming(false);
    setViewName("");
    if (v) router.push(`/list?view=${v.id}`);
  }

  return (
    <>
      <PageHeader title={view ? view.name : "List"} subtitle={`${filtered.length} tasks, grouped by phase`}>
        <button className={buttonClass} onClick={() => openNew()}>
          <Plus className="size-4" /> New task
        </button>
      </PageHeader>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <input id="list-search" aria-label="Search tasks" className={cn(inputClass, "w-44")} placeholder="Search…" value={filters.q ?? ""} onChange={(e) => set("q", e.target.value)} />
        <select id="list-status" aria-label="Status" className={cn(inputClass, "w-auto")} value={filters.status ?? "open"} onChange={(e) => set("status", e.target.value as ViewFilters["status"])}>
          <option value="open">Open tasks</option>
          <option value="all">All tasks</option>
          {STATUSES.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
        <select id="list-phase" aria-label="Phase" className={cn(inputClass, "w-auto")} value={filters.phaseId ?? ""} onChange={(e) => set("phaseId", e.target.value)}>
          <option value="">All phases</option>
          {PHASES.map((p) => (
            <option key={p.id} value={p.id}>{p.code} · {p.name}</option>
          ))}
        </select>
        <select id="list-label" aria-label="Label" className={cn(inputClass, "w-auto")} value={filters.labelId ?? ""} onChange={(e) => set("labelId", e.target.value)}>
          <option value="">All labels</option>
          {labels.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
        </select>
        <select id="list-assignee" aria-label="Assignee" className={cn(inputClass, "w-auto")} value={filters.assignee ?? ""} onChange={(e) => set("assignee", e.target.value)}>
          <option value="">Anyone</option>
          <option value="me">Assigned to me</option>
          <option value="none">Unassigned</option>
          {members.filter((m) => m.userId !== session.user.id).map((m) => (
            <option key={m.userId} value={m.userId}>{memberName(m)}</option>
          ))}
        </select>
        <select id="list-due" aria-label="Due" className={cn(inputClass, "w-auto")} value={filters.due ?? ""} onChange={(e) => set("due", e.target.value as ViewFilters["due"])}>
          <option value="">Any due date</option>
          <option value="overdue">Overdue</option>
          <option value="week">Due within 7 days</option>
          <option value="month">Due within 31 days</option>
        </select>
        {changed && (
          <button className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg" onClick={() => setFilters(view ? { ...EMPTY, ...view.filters } : EMPTY)}>
            <X className="size-4" /> Reset
          </button>
        )}
      </div>

      {/* Save or manage the view */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {naming ? (
          <>
            <input
              id="view-name"
              autoFocus
              maxLength={60}
              className={cn(inputClass, "w-56")}
              placeholder="e.g. Waiting on 동일제약"
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") save();
                if (e.key === "Escape") setNaming(false);
              }}
            />
            <button className={buttonClass} onClick={save}>Save view</button>
            <button className={ghostButtonClass} onClick={() => setNaming(false)}>Cancel</button>
          </>
        ) : (
          <>
            {view && changed && (
              <button className={ghostButtonClass} onClick={() => updateView(view.id, { filters })}>Update “{view.name}”</button>
            )}
            {(changed || !view) && (
              <button className={ghostButtonClass} onClick={() => setNaming(true)}>
                <Bookmark className="size-4" /> {view ? "Save as new view" : "Save these filters as a view"}
              </button>
            )}
            {view &&
              (confirmDelete ? (
                <span className="flex items-center gap-2">
                  Delete this view? The tasks stay.
                  <button className="font-semibold text-bad" onClick={() => { deleteView(view.id); router.push("/list"); }}>Delete</button>
                  <button className="text-muted" onClick={() => setConfirmDelete(false)}>Keep</button>
                </span>
              ) : (
                <button className="inline-flex items-center gap-1 text-muted hover:text-bad" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="size-4" /> Delete view
                </button>
              ))}
          </>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="bg-sunk text-left font-mono text-[11px] tracking-wider text-muted uppercase">
              <th className="w-10 px-3 py-2 font-medium"><span className="sr-only">Done</span></th>
              <th className="px-3 py-2 font-medium">Task</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Owner</th>
              <th className="px-3 py-2 font-medium">Due</th>
              <th className="px-3 py-2 font-medium">Doc</th>
            </tr>
          </thead>
          {PHASES.map((p) => {
            const rows = filtered.filter((t) => t.phaseId === p.id).sort((a, b) => a.due.localeCompare(b.due));
            if (!rows.length) return null;
            return (
              <tbody key={p.id} className="border-t border-line">
                <tr>
                  <td colSpan={6} className="px-3 pt-3 pb-1 text-xs font-semibold">
                    <span className="font-mono text-accent">{p.code}</span> {p.name} <span className="font-normal text-muted">· {rows.length}</span>
                  </td>
                </tr>
                {rows.map((t) => {
                  const owner = members.find((m) => m.userId === t.assigneeId);
                  return (
                    <tr key={t.id} className="hover:bg-sunk/60">
                      <td className="px-3 py-1.5">
                        <input
                          id={`done-${t.id}`}
                          type="checkbox"
                          aria-label={`Mark "${t.title}" done`}
                          className="size-4 accent-[var(--accent)]"
                          checked={t.status === "done"}
                          onChange={(e) => updateTask(t.id, { status: e.target.checked ? "done" : "todo" })}
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button onClick={() => openTask(t.id)} className={cn("text-left hover:text-accent", t.status === "done" && "text-muted line-through")}>
                            {t.title}
                          </button>
                          <TaskLabels taskId={t.id} labels={labels} taskLabels={taskLabels} />
                          <PriorityPill priority={t.priority} />
                          <OverduePill task={t} />
                        </div>
                      </td>
                      <td className="px-3 py-1.5"><StatusPill status={t.status} /></td>
                      <td className="px-3 py-1.5">
                        {owner ? (
                          <span className="flex items-center gap-1.5 text-xs whitespace-nowrap"><Avatar member={owner} />{memberName(owner)}</span>
                        ) : (
                          <span className="text-xs text-muted">–</span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap text-muted">{formatDate(t.due)}</td>
                      <td className="px-3 py-1.5">
                        {t.docUrl && (
                          <a href={t.docUrl} target="_blank" rel="noreferrer" className="text-accent" aria-label="Open linked document">
                            <ExternalLink className="size-4" />
                          </a>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
        </table>
        {filtered.length === 0 && <p className="p-6 text-center text-sm text-muted">No tasks match. Try another filter.</p>}
      </div>
    </>
  );
}
