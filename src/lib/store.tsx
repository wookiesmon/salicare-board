"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { buildTemplate, type Dependency, type Label, type LabelColor, type Member, type SavedView, type Status, type Task, type TaskLabel, type ViewFilters } from "./data";
import { notifySlack } from "./slack-client";
import { supabase } from "./supabase";

// Tasks saved by the first, browser-only version of the app. Offered as an import on first setup.
export const LEGACY_STORAGE_KEY = "salicare-board:v1";

export type Workspace = { id: string; name: string; launchDate: string; launchTaskId?: string | null };

type TaskRow = {
  id: string;
  title: string;
  phase_id: string;
  status: Status;
  priority: Task["priority"];
  due: string;
  start_date: string | null;
  notes: string | null;
  doc_url: string | null;
  assignee_id: string | null;
};

const fromRow = (r: TaskRow): Task => ({
  id: r.id,
  title: r.title,
  phaseId: r.phase_id,
  status: r.status,
  priority: r.priority,
  due: r.due,
  startDate: r.start_date ?? undefined,
  notes: r.notes ?? undefined,
  docUrl: r.doc_url ?? undefined,
  assigneeId: r.assignee_id ?? undefined,
});

const toRow = (t: Partial<Task>) => {
  const row: Record<string, unknown> = {};
  if (t.title !== undefined) row.title = t.title;
  if (t.phaseId !== undefined) row.phase_id = t.phaseId;
  if (t.status !== undefined) row.status = t.status;
  if (t.priority !== undefined) row.priority = t.priority;
  if (t.due !== undefined) row.due = t.due;
  if ("startDate" in t) row.start_date = t.startDate || null;
  if ("notes" in t) row.notes = t.notes || null;
  if ("docUrl" in t) row.doc_url = t.docUrl || null;
  if ("assigneeId" in t) row.assignee_id = t.assigneeId || null;
  return row;
};

type Store = {
  session: Session;
  workspace: Workspace;
  launchDate: string;
  tasks: Task[];
  deps: Dependency[];
  labels: Label[];
  taskLabels: TaskLabel[];
  members: Member[];
  invites: string[];
  views: SavedView[];
  isOwner: boolean;
  error: string | null;
  /** A short "what happened" message, e.g. after later tasks were rescheduled. */
  notice: string | null;
  clearNotice: () => void;
  clearError: () => void;
  reportError: (what: string, message: string) => void;
  addTask: (t: Omit<Task, "id">, labelIds?: string[]) => Promise<void>;
  updateTask: (id: string, patch: Partial<Task>) => void;
  moveTask: (id: string, status: Status) => void;
  deleteTask: (id: string) => void;
  addDependency: (taskId: string, dependsOnId: string) => Promise<void>;
  removeDependency: (taskId: string, dependsOnId: string) => void;
  setLaunchDate: (iso: string) => void;
  createLabel: (name: string, color: LabelColor) => Promise<Label | null>;
  updateLabel: (id: string, patch: Partial<Omit<Label, "id">>) => void;
  deleteLabel: (id: string) => void;
  toggleTaskLabel: (taskId: string, labelId: string) => void;
  inviteMember: (email: string) => Promise<boolean>;
  cancelInvite: (email: string) => void;
  removeMember: (userId: string) => void;
  setDisplayName: (name: string) => void;
  saveView: (name: string, filters: ViewFilters) => Promise<SavedView | null>;
  updateView: (id: string, patch: Partial<Omit<SavedView, "id">>) => void;
  deleteView: (id: string) => void;
  resetTemplate: () => Promise<void>;
  signOut: () => void;
};

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({
  session,
  workspace: initialWorkspace,
  children,
}: {
  session: Session;
  workspace: Workspace;
  children: React.ReactNode;
}) {
  const [workspace, setWorkspace] = useState(initialWorkspace);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [deps, setDeps] = useState<Dependency[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [taskLabels, setTaskLabels] = useState<TaskLabel[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<string[]>([]);
  const [views, setViews] = useState<SavedView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const wsId = workspace.id;
  const tasksRef = useRef(tasks);
  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);

  const fail = useCallback((what: string, message: string) => {
    setError(`Couldn't ${what}: ${message}. Your change may not be saved. Reload the page to see the latest data.`);
  }, []);

  const loadTasks = useCallback(async () => {
    const { data, error } = await supabase.from("tasks").select("*").eq("workspace_id", wsId).order("due");
    if (error) fail("load tasks", error.message);
    else setTasks((data as TaskRow[]).map(fromRow));
  }, [wsId, fail]);

  const loadDeps = useCallback(async () => {
    const { data, error } = await supabase.from("task_dependencies").select("task_id, depends_on_id").eq("workspace_id", wsId);
    if (error) fail("load task links", error.message);
    else setDeps((data as { task_id: string; depends_on_id: string }[]).map((d) => ({ taskId: d.task_id, dependsOnId: d.depends_on_id })));
  }, [wsId, fail]);

  // Labels, team and saved views. Kept apart from tasks so a failure here never hides the plan.
  const loadExtras = useCallback(async () => {
    const [lb, tl, wm, inv, sv] = await Promise.all([
      supabase.from("labels").select("id, name, color").eq("workspace_id", wsId).order("created_at"),
      supabase.from("task_labels").select("task_id, label_id").eq("workspace_id", wsId),
      supabase.from("workspace_members").select("user_id, role").eq("workspace_id", wsId),
      supabase.from("workspace_invites").select("email").eq("workspace_id", wsId).order("created_at"),
      supabase.from("saved_views").select("id, name, filters").eq("workspace_id", wsId).order("position").order("created_at"),
    ]);
    const firstError = [lb, tl, wm, inv, sv].find((r) => r.error)?.error;
    if (firstError) return fail("load labels and team", firstError.message);
    setLabels(lb.data as Label[]);
    setTaskLabels((tl.data as { task_id: string; label_id: string }[]).map((x) => ({ taskId: x.task_id, labelId: x.label_id })));
    setInvites((inv.data as { email: string }[]).map((x) => x.email));
    setViews(sv.data as SavedView[]);
    const rows = wm.data as { user_id: string; role: Member["role"] }[];
    const { data: profiles } = await supabase.from("profiles").select("id, email, display_name").in("id", rows.map((r) => r.user_id));
    const byId = new Map((profiles ?? []).map((p: { id: string; email: string; display_name: string | null }) => [p.id, p]));
    setMembers(
      rows.map((r) => {
        const p = byId.get(r.user_id);
        const isMe = r.user_id === session.user.id;
        return {
          userId: r.user_id,
          role: r.role,
          email: p?.email ?? (isMe ? session.user.email ?? "" : "member"),
          displayName: p?.display_name ?? undefined,
        };
      }),
    );
  }, [wsId, fail, session.user.id, session.user.email]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    loadTasks();
    loadDeps();
    loadExtras();
  }, [loadTasks, loadDeps, loadExtras]);

  // The database pushes blocked tasks later when a blocker slips. Reload and say what moved.
  const refreshAfterReschedule = useCallback(
    async (changedId: string) => {
      const before = new Map(tasksRef.current.map((t) => [t.id, t.due]));
      const [{ data, error }, ws] = await Promise.all([
        supabase.from("tasks").select("*").eq("workspace_id", wsId).order("due"),
        supabase.from("workspaces").select("launch_date").eq("id", wsId).single(),
      ]);
      if (error) {
        fail("reload tasks", error.message);
        return 0;
      }
      const fresh = (data as TaskRow[]).map(fromRow);
      setTasks(fresh);
      if (ws.data) setWorkspace((w) => ({ ...w, launchDate: ws.data.launch_date }));
      const moved = fresh.filter((t) => t.id !== changedId && before.has(t.id) && before.get(t.id) !== t.due);
      if (moved.length) {
        const launchMoved = workspace.launchTaskId && moved.some((t) => t.id === workspace.launchTaskId);
        setNotice(
          `${moved.length} later task${moved.length > 1 ? "s" : ""} moved to keep the order` +
            (launchMoved && ws.data ? `. Launch is now ${ws.data.launch_date}.` : "."),
        );
      }
      return moved.length;
    },
    [wsId, fail, workspace.launchTaskId],
  );

  // Changes are applied on screen immediately, then saved; errors show a banner.
  const addTask = useCallback(
    async (t: Omit<Task, "id">, labelIds: string[] = []) => {
      const task = { ...t, id: crypto.randomUUID() };
      setTasks((s) => [...s, task]);
      const { error } = await supabase.from("tasks").insert({ id: task.id, workspace_id: wsId, ...toRow(task) });
      if (error) return fail("add the task", error.message);
      notifySlack({ type: "created", taskId: task.id });
      if (!labelIds.length) return;
      setTaskLabels((tl) => [...tl, ...labelIds.map((labelId) => ({ taskId: task.id, labelId }))]);
      const res = await supabase
        .from("task_labels")
        .insert(labelIds.map((labelId) => ({ workspace_id: wsId, task_id: task.id, label_id: labelId })));
      if (res.error) fail("add the labels", res.error.message);
    },
    [wsId, fail],
  );

  const updateTask = useCallback(
    (id: string, patch: Partial<Task>) => {
      const before = tasksRef.current.find((t) => t.id === id);
      const launchBefore = workspace.launchDate;
      setTasks((s) => s.map((t) => (t.id === id ? { ...t, ...patch } : t)));
      supabase
        .from("tasks")
        .update(toRow(patch))
        .eq("id", id)
        .then(async ({ error }) => {
          if (error) return fail("save the task", error.message);
          const dueChanged = !!before && patch.due !== undefined && patch.due !== before.due;
          const moved = "due" in patch || "startDate" in patch ? await refreshAfterReschedule(id) : 0;
          // Tell Slack only about real changes; the panel's Save sends every field.
          if (!before) return;
          if (patch.status !== undefined && patch.status !== before.status) notifySlack({ type: "status", taskId: id, from: before.status });
          if ("assigneeId" in patch && (patch.assigneeId || undefined) !== before.assigneeId) notifySlack({ type: "assigned", taskId: id });
          if (dueChanged) notifySlack({ type: "rescheduled", taskId: id, from: before.due, moved, launchFrom: launchBefore });
        });
    },
    [fail, refreshAfterReschedule, workspace.launchDate],
  );

  const moveTask = useCallback((id: string, status: Status) => updateTask(id, { status }), [updateTask]);

  const deleteTask = useCallback(
    (id: string) => {
      setTasks((s) => s.filter((t) => t.id !== id));
      supabase
        .from("tasks")
        .delete()
        .eq("id", id)
        .then(({ error }) => error && fail("delete the task", error.message));
    },
    [fail],
  );

  const addDependency = useCallback(
    async (taskId: string, dependsOnId: string) => {
      const { error } = await supabase
        .from("task_dependencies")
        .insert({ workspace_id: wsId, task_id: taskId, depends_on_id: dependsOnId });
      if (error) {
        const loop = error.message.includes("loop");
        return fail("link the tasks", loop ? "that link would make the tasks wait on each other in a circle" : error.message);
      }
      setDeps((d) => [...d, { taskId, dependsOnId }]);
      await refreshAfterReschedule(taskId);
    },
    [wsId, fail, refreshAfterReschedule],
  );

  const removeDependency = useCallback(
    (taskId: string, dependsOnId: string) => {
      setDeps((d) => d.filter((x) => !(x.taskId === taskId && x.dependsOnId === dependsOnId)));
      supabase
        .from("task_dependencies")
        .delete()
        .eq("task_id", taskId)
        .eq("depends_on_id", dependsOnId)
        .then(({ error }) => error && fail("remove the link", error.message));
    },
    [fail],
  );

  const setLaunchDate = useCallback(
    (iso: string) => {
      if (!iso) return;
      // With a launch task, its due date is the launch date; the database keeps them in step.
      if (workspace.launchTaskId && tasksRef.current.some((t) => t.id === workspace.launchTaskId)) {
        updateTask(workspace.launchTaskId, { due: iso });
        setWorkspace((w) => ({ ...w, launchDate: iso }));
        return;
      }
      setWorkspace((w) => ({ ...w, launchDate: iso }));
      supabase
        .from("workspaces")
        .update({ launch_date: iso })
        .eq("id", wsId)
        .then(({ error }) => error && fail("save the launch date", error.message));
    },
    [wsId, fail, workspace.launchTaskId, updateTask],
  );

  const resetTemplate = useCallback(async () => {
    const fresh = buildTemplate(workspace.launchDate);
    const del = await supabase.from("tasks").delete().eq("workspace_id", wsId);
    if (del.error) return fail("reset tasks", del.error.message);
    const ins = await supabase.from("tasks").insert(fresh.map((t) => ({ id: t.id, workspace_id: wsId, ...toRow(t) })));
    if (ins.error) return fail("reset tasks", ins.error.message);
    setTasks(fresh);
    setDeps([]);
    setWorkspace((w) => ({ ...w, launchTaskId: null }));
  }, [wsId, workspace.launchDate, fail]);

  const createLabel = useCallback(
    async (name: string, color: LabelColor) => {
      const { data, error } = await supabase.from("labels").insert({ workspace_id: wsId, name: name.trim(), color }).select("id, name, color").single();
      if (error) {
        fail("add the label", error.message.includes("duplicate") ? "a label with that name already exists" : error.message);
        return null;
      }
      setLabels((l) => [...l, data as Label]);
      return data as Label;
    },
    [wsId, fail],
  );

  const updateLabel = useCallback(
    (id: string, patch: Partial<Omit<Label, "id">>) => {
      setLabels((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)));
      supabase.from("labels").update(patch).eq("id", id).then(({ error }) => error && fail("save the label", error.message));
    },
    [fail],
  );

  const deleteLabel = useCallback(
    (id: string) => {
      setLabels((l) => l.filter((x) => x.id !== id));
      setTaskLabels((tl) => tl.filter((x) => x.labelId !== id));
      supabase.from("labels").delete().eq("id", id).then(({ error }) => error && fail("delete the label", error.message));
    },
    [fail],
  );

  const toggleTaskLabel = useCallback(
    (taskId: string, labelId: string) => {
      const has = taskLabels.some((x) => x.taskId === taskId && x.labelId === labelId);
      if (has) {
        setTaskLabels((tl) => tl.filter((x) => !(x.taskId === taskId && x.labelId === labelId)));
        supabase.from("task_labels").delete().eq("task_id", taskId).eq("label_id", labelId)
          .then(({ error }) => error && fail("remove the label", error.message));
      } else {
        setTaskLabels((tl) => [...tl, { taskId, labelId }]);
        supabase.from("task_labels").insert({ workspace_id: wsId, task_id: taskId, label_id: labelId })
          .then(({ error }) => error && fail("add the label", error.message));
      }
    },
    [taskLabels, wsId, fail],
  );

  const inviteMember = useCallback(
    async (email: string) => {
      const clean = email.trim().toLowerCase();
      const { error } = await supabase.from("workspace_invites").insert({ workspace_id: wsId, email: clean });
      if (error) {
        fail("send the invite", error.message.includes("duplicate") ? "that email is already invited" : error.message);
        return false;
      }
      setInvites((i) => [...i, clean]);
      return true;
    },
    [wsId, fail],
  );

  const cancelInvite = useCallback(
    (email: string) => {
      setInvites((i) => i.filter((x) => x !== email));
      supabase.from("workspace_invites").delete().eq("workspace_id", wsId).eq("email", email)
        .then(({ error }) => error && fail("cancel the invite", error.message));
    },
    [wsId, fail],
  );

  const removeMember = useCallback(
    (userId: string) => {
      setMembers((m) => m.filter((x) => x.userId !== userId));
      supabase.from("workspace_members").delete().eq("workspace_id", wsId).eq("user_id", userId)
        .then(({ error }) => error && fail("remove the member", error.message));
    },
    [wsId, fail],
  );

  const setDisplayName = useCallback(
    (name: string) => {
      const me = session.user.id;
      setMembers((m) => m.map((x) => (x.userId === me ? { ...x, displayName: name || undefined } : x)));
      supabase.from("profiles").update({ display_name: name.trim() || null }).eq("id", me)
        .then(({ error }) => error && fail("save your name", error.message));
    },
    [session.user.id, fail],
  );

  const saveView = useCallback(
    async (name: string, filters: ViewFilters) => {
      const { data, error } = await supabase
        .from("saved_views")
        .insert({ workspace_id: wsId, name: name.trim(), filters, position: views.length })
        .select("id, name, filters")
        .single();
      if (error) {
        fail("save the view", error.message);
        return null;
      }
      setViews((v) => [...v, data as SavedView]);
      return data as SavedView;
    },
    [wsId, fail, views.length],
  );

  const updateView = useCallback(
    (id: string, patch: Partial<Omit<SavedView, "id">>) => {
      setViews((v) => v.map((x) => (x.id === id ? { ...x, ...patch } : x)));
      supabase.from("saved_views").update(patch).eq("id", id).then(({ error }) => error && fail("save the view", error.message));
    },
    [fail],
  );

  const deleteView = useCallback(
    (id: string) => {
      setViews((v) => v.filter((x) => x.id !== id));
      supabase.from("saved_views").delete().eq("id", id).then(({ error }) => error && fail("delete the view", error.message));
    },
    [fail],
  );

  const isOwner = members.some((m) => m.userId === session.user.id && m.role === "owner");

  const signOut = useCallback(() => {
    supabase.auth.signOut();
  }, []);

  return (
    <StoreContext.Provider
      value={{
        session,
        workspace,
        launchDate: workspace.launchDate,
        tasks,
        deps,
        labels,
        taskLabels,
        members,
        invites,
        views,
        isOwner,
        error,
        notice,
        clearNotice: () => setNotice(null),
        clearError: () => setError(null),
        reportError: fail,
        addTask,
        updateTask,
        moveTask,
        deleteTask,
        addDependency,
        removeDependency,
        setLaunchDate,
        createLabel,
        updateLabel,
        deleteLabel,
        toggleTaskLabel,
        inviteMember,
        cancelInvite,
        removeMember,
        setDisplayName,
        saveView,
        updateView,
        deleteView,
        resetTemplate,
        signOut,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore(): Store {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used inside StoreProvider");
  return ctx;
}

/** Creates a workspace with the given tasks (template or imported). */
export async function createWorkspace(name: string, launchDate: string, tasks: Task[]): Promise<string | null> {
  const { data: id, error } = await supabase.rpc("create_workspace", { ws_name: name, ws_launch_date: launchDate });
  if (error) return error.message;
  const ins = await supabase.from("tasks").insert(tasks.map((t) => ({ id: t.id, workspace_id: id, ...toRow(t) })));
  return ins.error?.message ?? null;
}
