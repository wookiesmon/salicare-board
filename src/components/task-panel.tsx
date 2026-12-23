"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { ArrowRight, Check, ExternalLink, Lock, Plus, Trash2, X } from "lucide-react";
import { blockersOf, dependentsOf, formatDate, LABEL_COLORS, memberName, PHASES, PRIORITY_LABEL, STATUSES, todayISO, type Label, type Priority, type Status, type Task } from "@/lib/data";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { buttonClass, ghostButtonClass, inputClass, LABEL_DOT, LabelChip, StatusPill } from "./ui";

type PanelState = { mode: "closed" } | { mode: "new"; defaults?: Partial<Task> } | { mode: "edit"; id: string };

type PanelApi = {
  openNew: (defaults?: Partial<Task>) => void;
  openTask: (id: string) => void;
};

const PanelContext = createContext<PanelApi | null>(null);

export function useTaskPanel(): PanelApi {
  const ctx = useContext(PanelContext);
  if (!ctx) throw new Error("useTaskPanel must be used inside TaskPanelProvider");
  return ctx;
}

export function TaskPanelProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<PanelState>({ mode: "closed" });
  const openNew = useCallback((defaults?: Partial<Task>) => setState({ mode: "new", defaults }), []);
  const openTask = useCallback((id: string) => setState({ mode: "edit", id }), []);
  const close = useCallback(() => setState({ mode: "closed" }), []);

  // "C" opens quick-add from anywhere, like Linear.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "Escape") close();
      if ((e.key === "c" || e.key === "C") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        openNew();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openNew, close]);

  return (
    <PanelContext.Provider value={{ openNew, openTask }}>
      {children}
      {state.mode !== "closed" && (
        <TaskSheet key={state.mode === "edit" ? state.id : "new"} state={state} onClose={close} />
      )}
    </PanelContext.Provider>
  );
}

function TaskSheet({ state, onClose }: { state: Exclude<PanelState, { mode: "closed" }>; onClose: () => void }) {
  const { tasks, deps, labels, taskLabels, members, addTask, updateTask, deleteTask, addDependency, removeDependency, toggleTaskLabel, createLabel } = useStore();
  const { openTask } = useTaskPanel();
  const existing = state.mode === "edit" ? tasks.find((t) => t.id === state.id) : undefined;
  const defaults = state.mode === "new" ? state.defaults : undefined;

  const [draft, setDraft] = useState<Omit<Task, "id">>(() => ({
    title: existing?.title ?? defaults?.title ?? "",
    phaseId: existing?.phaseId ?? defaults?.phaseId ?? PHASES[0].id,
    status: existing?.status ?? defaults?.status ?? "todo",
    priority: existing?.priority ?? defaults?.priority ?? "p2",
    due: existing?.due ?? defaults?.due ?? todayISO(),
    startDate: existing?.startDate ?? "",
    assigneeId: existing?.assigneeId ?? defaults?.assigneeId ?? "",
    notes: existing?.notes ?? "",
    docUrl: existing?.docUrl ?? "",
  }));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);
  // New tasks collect labels here and save them with the task; existing tasks save each toggle at once.
  const [newLabelIds, setNewLabelIds] = useState<string[]>([]);
  const selectedLabelIds = existing
    ? taskLabels.filter((x) => x.taskId === existing.id).map((x) => x.labelId)
    : newLabelIds;
  function toggleLabel(labelId: string) {
    if (existing) toggleTaskLabel(existing.id, labelId);
    else setNewLabelIds((ids) => (ids.includes(labelId) ? ids.filter((x) => x !== labelId) : [...ids, labelId]));
  }

  // Adding a blocker can push this task later on the server; keep the form in step
  // so pressing Save afterwards doesn't put the old dates back.
  const serverDue = existing?.due;
  const serverStart = existing?.startDate;
  useEffect(() => {
    if (!serverDue) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mirror server-side reschedule into the open form
    setDraft((d) => ({ ...d, due: serverDue, startDate: serverStart ?? "" }));
  }, [serverDue, serverStart]);

  const set = <K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) => setDraft((d) => ({ ...d, [k]: v }));

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.title.trim()) return;
    if (draft.startDate && draft.startDate > draft.due) {
      setDateError("The start date must be on or before the due date.");
      return;
    }
    const clean = {
      ...draft,
      title: draft.title.trim(),
      docUrl: draft.docUrl?.trim() || undefined,
      startDate: draft.startDate || undefined,
      assigneeId: draft.assigneeId || undefined,
    };
    if (existing) updateTask(existing.id, clean);
    else addTask(clean, newLabelIds);
    onClose();
  }

  const previewUrl = draft.docUrl?.includes("docs.google.com") ? draft.docUrl.replace(/\/edit.*$/, "/preview") : undefined;

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-black/30" onClick={onClose}>
      <form
        onSubmit={save}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto border-l border-line bg-surface p-5 shadow-xl"
        aria-label={existing ? "Edit task" : "New task"}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">{existing ? "Edit task" : "New task"}</h2>
          <button type="button" onClick={onClose} className="rounded p-1 text-muted hover:text-fg" aria-label="Close">
            <X className="size-5" />
          </button>
        </div>

        <label className="grid gap-1 text-sm">
          <span className="text-muted">Title</span>
          <input id="task-title" autoFocus className={inputClass} value={draft.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Ask Lab A for fluoride assay results" required />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1 text-sm">
            <span className="text-muted">Phase</span>
            <select id="task-phase" className={inputClass} value={draft.phaseId} onChange={(e) => set("phaseId", e.target.value)}>
              {PHASES.map((p) => (
                <option key={p.id} value={p.id}>{p.code} · {p.name}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-muted">Status</span>
            <select id="task-status" className={inputClass} value={draft.status} onChange={(e) => set("status", e.target.value as Status)}>
              {STATUSES.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-muted">Priority</span>
            <select id="task-priority" className={inputClass} value={draft.priority} onChange={(e) => set("priority", e.target.value as Priority)}>
              {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => (
                <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-muted">Start date <span className="text-xs">(optional)</span></span>
            <input id="task-start" type="date" className={inputClass} value={draft.startDate} onChange={(e) => { set("startDate", e.target.value); setDateError(null); }} />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-muted">Due date</span>
            <input id="task-due" type="date" className={inputClass} value={draft.due} onChange={(e) => { set("due", e.target.value); setDateError(null); }} required />
          </label>
        </div>
        {dateError && <p className="text-sm text-bad">{dateError}</p>}

        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1 text-sm">
            <span className="text-muted">Assignee</span>
            <select id="task-assignee" className={inputClass} value={draft.assigneeId} onChange={(e) => set("assigneeId", e.target.value)}>
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>{memberName(m)}</option>
              ))}
            </select>
          </label>
        </div>

        <LabelPicker labels={labels} selected={selectedLabelIds} onToggle={toggleLabel} onCreate={createLabel} />

        {existing && (
          <Links
            task={existing}
            blockers={blockersOf(existing.id, deps, tasks)}
            dependents={dependentsOf(existing.id, deps, tasks)}
            candidates={tasks.filter((t) => t.id !== existing.id && !deps.some((d) => d.taskId === existing.id && d.dependsOnId === t.id))}
            onAdd={(blockerId) => addDependency(existing.id, blockerId)}
            onRemove={(taskId, blockerId) => removeDependency(taskId, blockerId)}
            onOpen={openTask}
          />
        )}

        <label className="grid gap-1 text-sm">
          <span className="text-muted">Google Doc link</span>
          <input id="task-doc" type="url" className={inputClass} value={draft.docUrl} onChange={(e) => set("docUrl", e.target.value)} placeholder="https://docs.google.com/document/d/…" />
        </label>
        {draft.docUrl && (
          <div className="grid gap-2">
            <a href={draft.docUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-accent underline-offset-2 hover:underline">
              Open document <ExternalLink className="size-3.5" />
            </a>
            {previewUrl && (
              <iframe src={previewUrl} title="Document preview" className="h-56 w-full rounded-lg border border-line bg-bg" />
            )}
          </div>
        )}

        <label className="grid gap-1 text-sm">
          <span className="text-muted">Notes</span>
          <textarea id="task-notes" rows={4} className={inputClass} value={draft.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Supplier contact, quote numbers, decisions…" />
        </label>

        <div className="mt-auto flex items-center justify-between gap-2 pt-2">
          {existing ? (
            confirmDelete ? (
              <span className="flex items-center gap-2 text-sm">
                Delete this task?
                <button type="button" className="font-semibold text-bad" onClick={() => { deleteTask(existing.id); onClose(); }}>Delete</button>
                <button type="button" className="text-muted" onClick={() => setConfirmDelete(false)}>Keep</button>
              </span>
            ) : (
              <button type="button" className="inline-flex items-center gap-1 text-sm text-muted hover:text-bad" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="size-4" /> Delete
              </button>
            )
          ) : <span />}
          <div className="flex gap-2">
            <button type="button" className={ghostButtonClass} onClick={onClose}>Cancel</button>
            <button type="submit" className={buttonClass}>{existing ? "Save" : "Add task"}</button>
          </div>
        </div>
      </form>
    </div>
  );
}

/** "Blocked by" and "Blocks" lists. Links save immediately, separate from the form's Save. */
function Links({
  task,
  blockers,
  dependents,
  candidates,
  onAdd,
  onRemove,
  onOpen,
}: {
  task: Task;
  blockers: Task[];
  dependents: Task[];
  candidates: Task[];
  onAdd: (blockerId: string) => void;
  onRemove: (taskId: string, blockerId: string) => void;
  onOpen: (id: string) => void;
}) {
  const sorted = [...candidates].sort((a, b) => a.due.localeCompare(b.due));
  return (
    <section className="grid gap-3 rounded-lg border border-line bg-bg p-3 text-sm">
      <div className="grid gap-1.5">
        <div className="flex items-center gap-1.5 font-semibold"><Lock className="size-3.5" aria-hidden /> Blocked by</div>
        {blockers.length === 0 && <p className="text-xs text-muted">Nothing. This task can start any time.</p>}
        {blockers.map((b) => (
          <LinkRow key={b.id} task={b} onOpen={() => onOpen(b.id)} onRemove={() => onRemove(task.id, b.id)} />
        ))}
        <select
          id="task-add-blocker"
          aria-label="Add a task this one waits for"
          className={cn(inputClass, "py-1.5 text-xs")}
          value=""
          onChange={(e) => e.target.value && onAdd(e.target.value)}
        >
          <option value="">+ Add a task this one waits for…</option>
          {sorted.map((t) => (
            <option key={t.id} value={t.id}>{formatDate(t.due)} · {t.title}</option>
          ))}
        </select>
      </div>
      {dependents.length > 0 && (
        <div className="grid gap-1.5">
          <div className="flex items-center gap-1.5 font-semibold"><ArrowRight className="size-3.5" aria-hidden /> Blocks</div>
          {dependents.map((d) => (
            <LinkRow key={d.id} task={d} onOpen={() => onOpen(d.id)} onRemove={() => onRemove(d.id, task.id)} />
          ))}
        </div>
      )}
      <p className="text-xs text-muted">If this task&apos;s due date moves later, the tasks it blocks move later too, and so on down the chain to launch.</p>
    </section>
  );
}

function LinkRow({ task, onOpen, onRemove }: { task: Task; onOpen: () => void; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 truncate text-left hover:text-accent">{task.title}</button>
      <StatusPill status={task.status} />
      <span className="font-mono text-xs whitespace-nowrap text-muted">{formatDate(task.due)}</span>
      <button type="button" onClick={onRemove} className="rounded p-0.5 text-muted hover:text-bad" aria-label={`Remove link to ${task.title}`}>
        <X className="size-3.5" />
      </button>
    </div>
  );
}

function LabelPicker({
  labels,
  selected,
  onToggle,
  onCreate,
}: {
  labels: Label[];
  selected: string[];
  onToggle: (id: string) => void;
  onCreate: (name: string, color: Label["color"]) => Promise<Label | null>;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<Label["color"]>(LABEL_COLORS[labels.length % LABEL_COLORS.length]);

  async function create() {
    if (!name.trim()) return;
    const label = await onCreate(name, color);
    if (label) onToggle(label.id);
    setName("");
    setAdding(false);
  }

  return (
    <div className="grid gap-1.5 text-sm">
      <span className="text-muted">Labels</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {labels.map((l) => {
          const on = selected.includes(l.id);
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => onToggle(l.id)}
              aria-pressed={on}
              className={`rounded transition-opacity ${on ? "" : "opacity-45 hover:opacity-80"}`}
            >
              <LabelChip label={l} className={on ? "ring-1 ring-current" : ""} />
            </button>
          );
        })}
        {!adding && (
          <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-0.5 rounded border border-dashed border-line px-1.5 py-px text-[11px] text-muted hover:border-accent hover:text-accent">
            <Plus className="size-3" /> New label
          </button>
        )}
      </div>
      {adding && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            id="new-label-name"
            autoFocus
            className={cn(inputClass, "w-40 py-1 text-xs")}
            placeholder="e.g. 동일제약"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); create(); }
              if (e.key === "Escape") { e.stopPropagation(); setAdding(false); }
            }}
          />
          <div className="flex gap-1" role="radiogroup" aria-label="Label colour">
            {LABEL_COLORS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} onClick={() => setColor(c)}
                className={`flex size-4 items-center justify-center rounded-full ${LABEL_DOT[c]}`}>
                {color === c && <Check className="size-3 text-white" />}
              </button>
            ))}
          </div>
          <button type="button" className="text-xs font-semibold text-accent" onClick={create}>Add</button>
          <button type="button" className="text-xs text-muted" onClick={() => setAdding(false)}>Cancel</button>
        </div>
      )}
    </div>
  );
}
