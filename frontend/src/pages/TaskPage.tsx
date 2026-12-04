/**
 * `/tasks/t/:taskId` — one task in full.
 *
 * The side panel's fields (status, priority, assignee, due date) save the
 * moment they change; the title and description are edited together behind
 * an Edit button, like a document. Comments, attachments and links each have
 * their own endpoint and are written immediately. The history at the foot is
 * the server's record of every one of those changes.
 *
 * Description and comment HTML comes from the server's one sanitized Markdown
 * path, which is why it is inserted as HTML here.
 */

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, FileText, ClipboardList, ImagePlus, Link2, Loader2, X } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "../api/client";
import {
  documents as documentsApi,
  media as mediaApi,
  tasks as tasksApi,
  worklog as worklogApi,
} from "../api/endpoints";
import { useAuth } from "../auth/AuthContext";
import { ConfirmButton } from "../components/ConfirmButton";
import { ErrorFlash } from "../components/Flash";
import { Spinner } from "../components/Loading";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { Select } from "../components/Select";
import { DueBadge, useStatusLabel } from "../components/TaskBits";
import { formatDateTime } from "../format";
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskBody,
  type TaskDetail,
  type Uuid,
} from "../api/types";

/** How long to wait after the last keystroke before searching for a link target. */
const TYPING_PAUSE_MS = 250;

/** The full body the server expects, from the task as it stands plus a change. */
function bodyOf(task: TaskDetail, patch: Partial<TaskBody> = {}): TaskBody {
  return {
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    assignee_id: task.assignee_id,
    due_date: task.due_date,
    ...patch,
  };
}

export function TaskPage() {
  const { taskId } = useParams();
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const statusLabel = useStatusLabel();

  const taskKey = ["tasks", "item", taskId];
  const taskQuery = useQuery({
    queryKey: taskKey,
    queryFn: ({ signal }) => tasksApi.get(taskId!, signal),
    enabled: Boolean(taskId),
  });
  const usersQuery = useQuery({
    queryKey: ["tasks", "users"],
    queryFn: ({ signal }) => tasksApi.users(signal),
  });

  const task = taskQuery.data;
  useEffect(() => {
    document.title = t("docTitle", { page: task?.title ?? t("tasks.heading"), app: t("app.name") });
  }, [task?.title, t]);

  /** After any write: this task, its board, the project counts, "my tasks". */
  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["tasks"] });
  }

  const update = useMutation({
    mutationFn: (body: TaskBody) => tasksApi.update(taskId!, body),
    onSettled: refresh,
  });

  const remove = useMutation({
    mutationFn: () => tasksApi.remove(taskId!),
    onSuccess: async () => {
      const projectId = task?.project_id;
      queryClient.removeQueries({ queryKey: taskKey });
      await refresh();
      navigate(projectId ? `/tasks/${projectId}` : "/tasks", { replace: true });
    },
  });

  if (taskQuery.isPending) return <Spinner />;
  if (taskQuery.error || !task) {
    return (
      <>
        <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
          <Link to="/tasks">
            <ArrowLeft className="size-4" />
            {t("tasks.heading")}
          </Link>
        </Button>
        <ErrorFlash error={taskQuery.error ? errorMessage(taskQuery.error) : t("tasks.notFound")} />
      </>
    );
  }

  const canDelete = Boolean(user?.is_admin || (user && task.author_id === user.id));

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
        <Link to={`/tasks/${task.project_id}`}>
          <ArrowLeft className="size-4" />
          {task.project_name}
        </Link>
      </Button>

      <ErrorFlash error={update.error ? errorMessage(update.error) : null} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-6">
          <TitleAndDescription
            task={task}
            pending={update.isPending}
            onSave={(title, description) =>
              update.mutateAsync(bodyOf(task, { title, description }))
            }
          />
          <Attachments task={task} onChange={refresh} />
          <Links task={task} onChange={refresh} />
          <Comments task={task} onChange={refresh} />
        </div>

        <aside className="space-y-4">
          <Card>
            <CardContent className="space-y-4">
              <Field label={t("tasks.statusLabel")} id="task-status">
                <Select
                  id="task-status"
                  ariaLabel={t("tasks.statusLabel")}
                  value={task.status}
                  onChange={(v) => update.mutate(bodyOf(task, { status: v as TaskBody["status"] }))}
                  options={TASK_STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))}
                />
              </Field>
              <Field label={t("tasks.priorityLabel")} id="task-priority">
                <Select
                  id="task-priority"
                  ariaLabel={t("tasks.priorityLabel")}
                  value={task.priority}
                  onChange={(v) =>
                    update.mutate(bodyOf(task, { priority: v as TaskBody["priority"] }))
                  }
                  options={TASK_PRIORITIES.map((p) => ({ value: p, label: t(`tasks.priority.${p}`) }))}
                />
              </Field>
              <Field label={t("tasks.assignee")} id="task-assignee">
                <Select
                  id="task-assignee"
                  ariaLabel={t("tasks.assignee")}
                  value={task.assignee_id ?? ""}
                  onChange={(v) => update.mutate(bodyOf(task, { assignee_id: v || null }))}
                  options={[
                    { value: "", label: t("tasks.unassigned") },
                    ...(usersQuery.data ?? []).map((u) => ({ value: u.id, label: u.username })),
                  ]}
                />
              </Field>
              <Field label={t("tasks.dueDate")} id="task-due">
                <DueDateInput
                  id="task-due"
                  value={task.due_date}
                  onCommit={(due_date) => update.mutate(bodyOf(task, { due_date }))}
                />
                <div className="mt-1.5">
                  <DueBadge task={task} />
                </div>
              </Field>
              {update.isPending && <Spinner label={t("common.saving")} />}
            </CardContent>
          </Card>

          <div className="space-y-1 text-[13px] text-muted-foreground">
            <div>
              {t("tasks.createdBy", { name: task.author_username ?? t("tasks.unknownUser") })}
              {" · "}
              {formatDateTime(task.created_at)}
            </div>
            {task.completed_at && (
              <div>{t("tasks.completedAt", { when: formatDateTime(task.completed_at) })}</div>
            )}
          </div>

          {canDelete && (
            <div>
              <ConfirmButton
                label={t("common.delete")}
                confirmLabel={t("tasks.confirmDelete")}
                pending={remove.isPending}
                onConfirm={() => remove.mutate()}
              />
              <ErrorFlash error={remove.error ? errorMessage(remove.error) : null} />
            </div>
          )}

          <History task={task} />
        </aside>
      </div>
    </>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

/**
 * A date input that saves on blur or Enter, not on every change: typing a year
 * digit by digit passes through valid dates (0002, 0020, 0202…), and each one
 * would otherwise be a save and a line in the history.
 */
function DueDateInput({
  id,
  value,
  onCommit,
}: {
  id: string;
  value: string | null;
  onCommit: (value: string | null) => void;
}) {
  const [draft, setDraft] = useState(value ?? "");
  useEffect(() => setDraft(value ?? ""), [value]);

  function commit() {
    const next = draft || null;
    if (next !== value) onCommit(next);
  }

  return (
    <Input
      id={id}
      type="date"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        }
      }}
    />
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-2 text-base font-semibold">{children}</h2>;
}

function TitleAndDescription({
  task,
  pending,
  onSave,
}: {
  task: TaskDetail;
  pending: boolean;
  onSave: (title: string, description: string) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);

  function start() {
    setTitle(task.title);
    setDescription(task.description);
    setEditing(true);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await onSave(title, description);
      setEditing(false);
    } catch {
      // The page shows the error; keep the form open with what was typed.
    }
  }

  if (editing) {
    return (
      <form onSubmit={onSubmit} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="task-title">{t("tasks.title")}</Label>
          <Input id="task-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="task-description">{t("tasks.description")}</Label>
          <MarkdownEditor id="task-description" value={description} onChange={setDescription} />
        </div>
        <div className="flex gap-2">
          <Button type="submit" disabled={pending || !title.trim()}>
            {pending ? t("common.saving") : t("common.save")}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
            {t("common.cancel")}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <h1 className="mb-0 min-w-0 flex-1 break-words">{task.title}</h1>
        <Button variant="outline" size="sm" type="button" onClick={start}>
          {t("common.edit")}
        </Button>
      </div>
      {task.description ? (
        <div
          className="answer-prose"
          dangerouslySetInnerHTML={{ __html: task.description_html }}
        />
      ) : (
        <p className="text-muted-foreground">{t("tasks.descriptionEmpty")}</p>
      )}
    </div>
  );
}

function Attachments({ task, onChange }: { task: TaskDetail; onChange: () => Promise<void> }) {
  const { t } = useTranslation();
  const fileInput = useRef<HTMLInputElement>(null);

  const add = useMutation({
    mutationFn: async (file: File) => {
      const uploaded = await mediaApi.upload(file);
      await tasksApi.addAttachment(task.id, {
        file_path: uploaded.file_path,
        kind: uploaded.kind,
        original_name: uploaded.original_name,
      });
    },
    onSettled: onChange,
  });
  const remove = useMutation({
    mutationFn: (id: Uuid) => tasksApi.removeAttachment(id),
    onSettled: onChange,
  });

  return (
    <section>
      <SectionTitle>{t("tasks.attachments")}</SectionTitle>
      {task.attachments.length === 0 ? (
        <p className="mb-2 text-sm text-muted-foreground">{t("tasks.noAttachments")}</p>
      ) : (
        <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {task.attachments.map((a) => (
            <div key={a.id} className="relative overflow-hidden rounded-lg border bg-card">
              {a.kind === "image" ? (
                <a href={a.url} target="_blank" rel="noreferrer">
                  <img src={a.url} alt={a.original_name} className="max-h-64 w-full object-cover" />
                </a>
              ) : (
                <video src={a.url} controls preload="metadata" className="max-h-64 w-full bg-black" />
              )}
              <div className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground">
                <span className="min-w-0 flex-1 truncate">{a.original_name}</span>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`${t("common.remove")}: ${a.original_name}`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(a.id)}
                >
                  <X />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={add.isPending}
        onClick={() => fileInput.current?.click()}
      >
        {add.isPending ? <Loader2 className="animate-spin" /> : <ImagePlus />}
        {add.isPending ? t("tasks.uploading") : t("tasks.addAttachment")}
      </Button>
      <input
        ref={fileInput}
        type="file"
        className="hidden"
        accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) add.mutate(file);
        }}
      />
      <p className="mt-1.5 text-xs text-muted-foreground">{t("tasks.attachmentHint")}</p>
      <ErrorFlash
        error={add.error ? errorMessage(add.error) : remove.error ? errorMessage(remove.error) : null}
      />
    </section>
  );
}

type LinkKind = "document" | "worklog";

function Links({ task, onChange }: { task: TaskDetail; onChange: () => Promise<void> }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<LinkKind>("document");
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setQ(input.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [input]);

  const results = useQuery({
    queryKey: ["tasks", "link-search", kind, q],
    enabled: q.length > 0,
    queryFn: async ({ signal }) => {
      if (kind === "document") {
        const docs = await documentsApi.list({ q }, signal);
        return docs.map((d) => ({ id: d.id, label: d.title }));
      }
      const entries = await worklogApi.list({ q }, signal);
      return entries.map((w) => ({ id: w.id, label: w.title ?? w.location }));
    },
  });

  const linked = new Set(task.links.filter((l) => l.kind === kind).map((l) => l.target_id));

  const add = useMutation({
    mutationFn: (id: Uuid) =>
      tasksApi.addLink(task.id, kind === "document" ? { document_id: id } : { work_log_id: id }),
    onSuccess: () => setInput(""),
    onSettled: onChange,
  });
  const remove = useMutation({
    mutationFn: (id: Uuid) => tasksApi.removeLink(id),
    onSettled: onChange,
  });

  return (
    <section>
      <SectionTitle>{t("tasks.links")}</SectionTitle>
      {task.links.length === 0 ? (
        <p className="mb-2 text-sm text-muted-foreground">{t("tasks.noLinks")}</p>
      ) : (
        <ul className="mb-3 divide-y rounded-lg border bg-card">
          {task.links.map((l) => (
            <li key={l.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              {l.kind === "document" ? (
                <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
              ) : (
                <ClipboardList className="size-4 text-muted-foreground" aria-hidden="true" />
              )}
              <Link
                className="min-w-0 flex-1 truncate text-link hover:underline"
                to={l.kind === "document" ? `/templates/docs/${l.target_id}` : `/worklog/${l.target_id}`}
              >
                {l.label}
              </Link>
              <span className="text-xs text-muted-foreground">
                {l.kind === "document" ? t("tasks.linkDocument") : t("tasks.linkWorklog")}
              </span>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={`${t("common.remove")}: ${l.label}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(l.id)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        <div className="w-48">
          <Select
            ariaLabel={t("tasks.links")}
            value={kind}
            onChange={(v) => setKind(v as LinkKind)}
            options={[
              { value: "document", label: t("tasks.linkDocument") },
              { value: "worklog", label: t("tasks.linkWorklog") },
            ]}
          />
        </div>
        <Input
          className="min-w-48 flex-1"
          type="search"
          value={input}
          aria-label={t("tasks.linkSearchPlaceholder")}
          placeholder={t("tasks.linkSearchPlaceholder")}
          onChange={(e) => setInput(e.target.value)}
        />
      </div>
      {q && (
        <div className="mt-2 rounded-lg border bg-card">
          {results.isPending ? (
            <div className="p-3">
              <Spinner />
            </div>
          ) : results.data && results.data.length > 0 ? (
            <ul className="divide-y">
              {results.data.slice(0, 8).map((r) => (
                <li key={r.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{r.label}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={linked.has(r.id) || add.isPending}
                    onClick={() => add.mutate(r.id)}
                  >
                    <Link2 />
                    {t("common.add")}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mb-0 p-3 text-sm text-muted-foreground">{t("tasks.noResults")}</p>
          )}
        </div>
      )}
      <ErrorFlash
        error={
          results.error
            ? errorMessage(results.error)
            : add.error
              ? errorMessage(add.error)
              : remove.error
                ? errorMessage(remove.error)
                : null
        }
      />
    </section>
  );
}

function Comments({ task, onChange }: { task: TaskDetail; onChange: () => Promise<void> }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [body, setBody] = useState("");

  const add = useMutation({
    mutationFn: () => tasksApi.addComment(task.id, body),
    onSuccess: () => setBody(""),
    onSettled: onChange,
  });
  const remove = useMutation({
    mutationFn: (id: Uuid) => tasksApi.removeComment(id),
    onSettled: onChange,
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (body.trim()) add.mutate();
  }

  return (
    <section>
      <SectionTitle>{t("tasks.comments")}</SectionTitle>
      {task.comments.length === 0 ? (
        <p className="mb-3 text-sm text-muted-foreground">{t("tasks.noComments")}</p>
      ) : (
        <ul className="mb-4 space-y-3">
          {task.comments.map((c) => (
            <li key={c.id} className="rounded-lg border bg-card px-4 py-3">
              <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {c.author_username ?? t("tasks.unknownUser")}
                </span>
                <span>{formatDateTime(c.created_at)}</span>
                <span className="flex-1" />
                {(user?.is_admin || (user && c.author_id === user.id)) && (
                  <ConfirmButton
                    label={t("common.delete")}
                    confirmLabel={t("common.confirmDelete")}
                    pending={remove.isPending && remove.variables === c.id}
                    onConfirm={() => remove.mutate(c.id)}
                  />
                )}
              </div>
              <div className="answer-prose text-sm" dangerouslySetInnerHTML={{ __html: c.body_html }} />
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={onSubmit} className="space-y-2">
        <Textarea
          rows={3}
          value={body}
          aria-label={t("tasks.comments")}
          placeholder={t("tasks.commentPlaceholder")}
          onChange={(e) => setBody(e.target.value)}
        />
        <Button type="submit" disabled={add.isPending || !body.trim()}>
          {add.isPending ? t("tasks.posting") : t("tasks.addComment")}
        </Button>
      </form>
      <ErrorFlash
        error={add.error ? errorMessage(add.error) : remove.error ? errorMessage(remove.error) : null}
      />
    </section>
  );
}

function History({ task }: { task: TaskDetail }) {
  const { t } = useTranslation();
  if (task.events.length === 0) return null;
  return (
    <section>
      <SectionTitle>{t("tasks.history")}</SectionTitle>
      <ol className="space-y-2.5 border-l pl-3 text-[13px]">
        {task.events.map((e) => (
          <li key={e.id}>
            <div>
              <span className="font-medium">{e.actor_name}</span>{" "}
              <span className="text-muted-foreground">
                {t(`tasks.event.${e.kind}`, { defaultValue: e.kind })}
              </span>
            </div>
            {e.kind !== "created" && e.kind !== "commented" && e.kind !== "comment_deleted" && (
              <div className="break-words text-muted-foreground">{e.summary}</div>
            )}
            <time className="text-xs text-muted-foreground" dateTime={e.created_at}>
              {formatDateTime(e.created_at)}
            </time>
          </li>
        ))}
      </ol>
    </section>
  );
}
