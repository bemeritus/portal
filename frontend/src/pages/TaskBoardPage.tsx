/**
 * `/tasks/:projectId` — one project's kanban board.
 *
 * Four fixed columns (`todo` → `in_progress` → `review` → `done`). Cards are
 * dragged with the browser's own drag and drop: the drop is applied to the
 * cached board at once and then sent to the server, which renumbers the
 * column; a failed move refetches the board so it never shows a lie. On a
 * touch screen, where HTML drag and drop does not exist, a task's status is
 * changed from its own page instead.
 *
 * Filtering (text, assignee) happens here, in the browser: a board is small,
 * and a drop is always placed relative to the *whole* column, so a filtered
 * view still lands a card where it appears to go.
 */

import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, MessageSquare, Paperclip, Plus, UserRound } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { applyMove, dropIndex, isNoopMove } from "@/lib/taskBoard";
import { errorMessage } from "../api/client";
import { tasks as tasksApi } from "../api/endpoints";
import { useAuth } from "../auth/AuthContext";
import { ConfirmButton } from "../components/ConfirmButton";
import { ErrorFlash } from "../components/Flash";
import { Spinner } from "../components/Loading";
import { Select } from "../components/Select";
import { DueBadge, PriorityBadge, isOverdue, useStatusLabel } from "../components/TaskBits";
import { TASK_STATUSES, type TaskProject, type TaskStatus, type TaskSummary } from "../api/types";

/** The assignee filter's two values that are not a user id. */
const ANYONE = "";
const UNASSIGNED = "__none__";

export function TaskBoardPage() {
  const { projectId } = useParams();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState("");
  const [assignee, setAssignee] = useState(ANYONE);
  const [editing, setEditing] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);

  const projectQuery = useQuery({
    queryKey: ["tasks", "project", projectId],
    queryFn: ({ signal }) => tasksApi.project(projectId!, signal),
    enabled: Boolean(projectId),
  });
  const boardKey = ["tasks", "board", projectId];
  const boardQuery = useQuery({
    queryKey: boardKey,
    queryFn: ({ signal }) => tasksApi.board(projectId!, signal),
    enabled: Boolean(projectId),
  });
  const usersQuery = useQuery({
    queryKey: ["tasks", "users"],
    queryFn: ({ signal }) => tasksApi.users(signal),
  });

  const project = projectQuery.data;
  useEffect(() => {
    document.title = t("docTitle", { page: project?.name ?? t("tasks.heading"), app: t("app.name") });
  }, [project?.name, t]);

  // Every column in board order — the server's order, which drops rewrite.
  const columns = useMemo(() => {
    const byStatus = new Map<TaskStatus, TaskSummary[]>(TASK_STATUSES.map((s) => [s, []]));
    for (const task of boardQuery.data ?? []) byStatus.get(task.status)?.push(task);
    for (const list of byStatus.values()) list.sort((a, b) => a.position - b.position);
    return byStatus;
  }, [boardQuery.data]);

  const needle = filter.trim().toLowerCase();
  const visible = (task: TaskSummary) =>
    (!needle || task.title.toLowerCase().includes(needle)) &&
    (assignee === ANYONE ||
      (assignee === UNASSIGNED ? task.assignee_id === null : task.assignee_id === assignee));

  const move = useMutation({
    mutationFn: ({ id, status, index }: { id: string; status: TaskStatus; index: number }) =>
      tasksApi.move(id, status, index),
    onMutate: ({ id, status, index }) => {
      setMoveError(null);
      queryClient.setQueryData<TaskSummary[]>(boardKey, (old) =>
        old ? applyMove(old, id, status, index) : old,
      );
    },
    onError: (e) => setMoveError(errorMessage(e)),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: boardKey });
      await queryClient.invalidateQueries({ queryKey: ["tasks", "project", projectId] });
      await queryClient.invalidateQueries({ queryKey: ["tasks", "mine"] });
    },
  });

  if (projectQuery.isPending) return <Spinner />;
  if (projectQuery.error || !project) {
    return (
      <>
        <BackLink />
        <ErrorFlash error={projectQuery.error ? errorMessage(projectQuery.error) : t("tasks.projectNotFound")} />
      </>
    );
  }

  return (
    <>
      <BackLink />
      {editing ? (
        <ProjectEditor project={project} onDone={() => setEditing(false)} />
      ) : (
        <ProjectHeader project={project} onEdit={() => setEditing(true)} />
      )}

      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <Input
            type="search"
            value={filter}
            aria-label={t("tasks.filterPlaceholder")}
            placeholder={t("tasks.filterPlaceholder")}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
        <div className="w-56">
          <Select
            ariaLabel={t("tasks.assignee")}
            value={assignee}
            onChange={setAssignee}
            options={[
              { value: ANYONE, label: t("tasks.anyone") },
              { value: UNASSIGNED, label: t("tasks.unassigned") },
              ...(usersQuery.data ?? []).map((u) => ({ value: u.id, label: u.username })),
            ]}
          />
        </div>
      </div>
      <p className="mb-3 text-xs text-muted-foreground">{t("tasks.dragHint")}</p>

      <ErrorFlash error={boardQuery.error ? errorMessage(boardQuery.error) : moveError} />

      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-3">
        {TASK_STATUSES.map((status) => (
          <Column
            key={status}
            projectId={project.id}
            status={status}
            tasks={columns.get(status) ?? []}
            visible={visible}
            loading={boardQuery.isPending}
            onDrop={(id, beforeId) => {
              const column = columns.get(status) ?? [];
              const index = dropIndex(column, id, beforeId);
              const current = boardQuery.data?.find((task) => task.id === id);
              // A drop back onto the same spot is not a change worth a request.
              if (!current || isNoopMove(column, current, status, index)) return;
              move.mutate({ id, status, index });
            }}
          />
        ))}
      </div>
    </>
  );
}

function BackLink() {
  const { t } = useTranslation();
  return (
    <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
      <Link to="/tasks">
        <ArrowLeft className="size-4" />
        {t("tasks.allProjects")}
      </Link>
    </Button>
  );
}

function ProjectHeader({ project, onEdit }: { project: TaskProject; onEdit: () => void }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canDelete = Boolean(user?.is_admin || (user && project.created_by === user.id));

  const remove = useMutation({
    mutationFn: () => tasksApi.removeProject(project.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      navigate("/tasks", { replace: true });
    },
  });

  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-start gap-3">
        <h1 className="mb-0 min-w-0 flex-1">{project.name}</h1>
        {project.archived && <Badge variant="secondary">{t("tasks.archivedBadge")}</Badge>}
        <Button variant="outline" size="sm" type="button" onClick={onEdit}>
          {t("tasks.editProject")}
        </Button>
        {canDelete && (
          <ConfirmButton
            label={t("common.delete")}
            confirmLabel={t("tasks.confirmDeleteProject")}
            pending={remove.isPending}
            onConfirm={() => remove.mutate()}
          />
        )}
      </div>
      {project.description && (
        <p className="mt-2 mb-0 whitespace-pre-wrap text-muted-foreground">{project.description}</p>
      )}
      <ErrorFlash error={remove.error ? errorMessage(remove.error) : null} />
    </div>
  );
}

function ProjectEditor({ project, onDone }: { project: TaskProject; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);

  const save = useMutation({
    mutationFn: (archived: boolean) =>
      tasksApi.updateProject(project.id, { name, description, archived }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      onDone();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) save.mutate(project.archived);
  }

  return (
    <Card className="mb-4">
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="edit-project-name">{t("tasks.projectName")}</Label>
            <Input id="edit-project-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-project-description">{t("tasks.projectDescription")}</Label>
            <Textarea
              id="edit-project-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <ErrorFlash error={save.error ? errorMessage(save.error) : null} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending || !name.trim()}>
              {save.isPending ? t("common.saving") : t("common.save")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={save.isPending || !name.trim()}
              onClick={() => save.mutate(!project.archived)}
            >
              {project.archived ? t("tasks.unarchive") : t("tasks.archive")}
            </Button>
            <Button type="button" variant="ghost" onClick={onDone}>
              {t("common.cancel")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

interface ColumnProps {
  projectId: string;
  status: TaskStatus;
  /** The whole column, in order — filtering only hides cards. */
  tasks: TaskSummary[];
  visible: (task: TaskSummary) => boolean;
  loading: boolean;
  /** `beforeId`: the card the drop landed above, or `null` for the end. */
  onDrop: (id: string, beforeId: string | null) => void;
}

/** The drag payload's type, so a file or a link dragged in is ignored. */
const DRAG_TYPE = "application/x-portal-task";

function Column({ projectId, status, tasks, visible, loading, onDrop }: ColumnProps) {
  const statusLabel = useStatusLabel();
  const { t } = useTranslation();
  const listRef = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const shown = tasks.filter(visible);

  /**
   * The first card whose middle is below the pointer: the drop goes above it.
   * The dragged card itself is skipped, so dropping it onto itself is a no-op.
   */
  function cardBelow(clientY: number, dragged: string): string | null {
    const cards = listRef.current?.querySelectorAll<HTMLElement>("[data-task-id]") ?? [];
    for (const card of cards) {
      if (card.dataset.taskId === dragged) continue;
      const box = card.getBoundingClientRect();
      if (clientY < box.top + box.height / 2) return card.dataset.taskId ?? null;
    }
    return null;
  }

  function onDragOver(e: DragEvent) {
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setOver(true);
  }

  function handleDrop(e: DragEvent) {
    setOver(false);
    const id = e.dataTransfer.getData(DRAG_TYPE);
    if (!id) return;
    e.preventDefault();
    onDrop(id, cardBelow(e.clientY, id));
  }

  return (
    <section
      aria-label={statusLabel(status)}
      className={cn(
        "flex w-72 shrink-0 flex-col rounded-xl border bg-muted/30 transition-colors",
        over && "border-primary bg-primary/5",
      )}
      onDragOver={onDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={handleDrop}
    >
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <h2 className="mb-0 flex-1 text-sm font-semibold">{statusLabel(status)}</h2>
        <Badge variant="secondary">{tasks.length}</Badge>
      </header>
      <div ref={listRef} className="flex min-h-16 flex-1 flex-col gap-2 px-2 pb-2">
        {loading ? (
          <Spinner />
        ) : shown.length === 0 ? (
          <p className="px-1 py-4 text-center text-xs text-muted-foreground">{t("tasks.emptyColumn")}</p>
        ) : (
          shown.map((task) => <TaskCard key={task.id} task={task} />)
        )}
      </div>
      <QuickAdd projectId={projectId} status={status} />
    </section>
  );
}

function TaskCard({ task }: { task: TaskSummary }) {
  const overdue = isOverdue(task);
  return (
    <div
      data-task-id={task.id}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, task.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className={cn(
        "cursor-grab rounded-lg border bg-card p-3 text-sm shadow-xs active:cursor-grabbing",
        overdue && "border-destructive/50",
      )}
    >
      <Link
        to={`/tasks/t/${task.id}`}
        className="mb-2 block font-medium break-words hover:underline"
        draggable={false}
      >
        {task.title}
      </Link>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <PriorityBadge priority={task.priority} />
        <DueBadge task={task} />
        {task.comment_count > 0 && (
          <span className="inline-flex items-center gap-0.5">
            <MessageSquare className="size-3.5" aria-hidden="true" />
            {task.comment_count}
          </span>
        )}
        {task.attachment_count > 0 && (
          <span className="inline-flex items-center gap-0.5">
            <Paperclip className="size-3.5" aria-hidden="true" />
            {task.attachment_count}
          </span>
        )}
        {task.assignee_username && (
          <span className="ml-auto inline-flex items-center gap-1">
            <UserRound className="size-3.5" aria-hidden="true" />
            {task.assignee_username}
          </span>
        )}
      </div>
    </div>
  );
}

function QuickAdd({ projectId, status }: { projectId: string; status: TaskStatus }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");

  const create = useMutation({
    mutationFn: () =>
      tasksApi.create(projectId, {
        title,
        description: "",
        status,
        priority: "normal",
        assignee_id: null,
        due_date: null,
      }),
    onSuccess: async () => {
      setTitle("");
      await queryClient.invalidateQueries({ queryKey: ["tasks", "board", projectId] });
      await queryClient.invalidateQueries({ queryKey: ["tasks", "project", projectId] });
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (title.trim()) create.mutate();
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="m-2 mt-0 justify-start text-muted-foreground"
        onClick={() => setOpen(true)}
      >
        <Plus />
        {t("tasks.addTask")}
      </Button>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-2 px-2 pb-2">
      <Input
        autoFocus
        value={title}
        aria-label={t("tasks.addTaskPlaceholder")}
        placeholder={t("tasks.addTaskPlaceholder")}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      />
      <ErrorFlash error={create.error ? errorMessage(create.error) : null} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={create.isPending || !title.trim()}>
          {create.isPending ? t("common.adding") : t("common.add")}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
