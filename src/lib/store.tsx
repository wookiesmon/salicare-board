"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { buildTemplate, type Dependency, type Status, type Task } from "./data";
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
  return row;
};

type Store = {
  session: Session;
  workspace: Workspace;
  launchDate: string;
  tasks: Task[];
  deps: Dependency[];
  error: string | null;
  /** A short "what happened" message, e.g. after later tasks were rescheduled. */
  notice: string | null;
  clearNotice: () => void;
  clearError: () => void;
  reportError: (what: string, message: string) => void;
  addTask: (t: Omit<Task, "id">) => void;
  updateTask: (id: string, patch: Partial<Task>) => void;
  moveTask: (id: string, status: Status) => void;
  deleteTask: (id: string) => void;
  addDependency: (taskId: string, dependsOnId: string) => Promise<void>;
  removeDependency: (taskId: string, dependsOnId: string) => void;
  setLaunchDate: (iso: string) => void;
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

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    loadTasks();
    loadDeps();
  }, [loadTasks, loadDeps]);

  // The database pushes blocked tasks later when a blocker slips. Reload and say what moved.
  const refreshAfterReschedule = useCallback(
    async (changedId: string) => {
      const before = new Map(tasksRef.current.map((t) => [t.id, t.due]));
      const [{ data, error }, ws] = await Promise.all([
        supabase.from("tasks").select("*").eq("workspace_id", wsId).order("due"),
        supabase.from("workspaces").select("launch_date").eq("id", wsId).single(),
      ]);
      if (error) return fail("reload tasks", error.message);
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
    },
    [wsId, fail, workspace.launchTaskId],
  );

  // Changes are applied on screen immediately, then saved; errors show a banner.
  const addTask = useCallback(
    (t: Omit<Task, "id">) => {
      const task = { ...t, id: crypto.randomUUID() };
      setTasks((s) => [...s, task]);
      supabase
        .from("tasks")
        .insert({ id: task.id, workspace_id: wsId, ...toRow(task) })
        .then(({ error }) => error && fail("add the task", error.message));
    },
    [wsId, fail],
  );

  const updateTask = useCallback(
    (id: string, patch: Partial<Task>) => {
      setTasks((s) => s.map((t) => (t.id === id ? { ...t, ...patch } : t)));
      supabase
        .from("tasks")
        .update(toRow(patch))
        .eq("id", id)
        .then(({ error }) => {
          if (error) return fail("save the task", error.message);
          if ("due" in patch || "startDate" in patch) refreshAfterReschedule(id);
        });
    },
    [fail, refreshAfterReschedule],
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
