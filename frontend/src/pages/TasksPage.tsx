/**
 * `/tasks` — the task manager's front page: the caller's own open tasks, then
 * every project as a card with its column counts, and a form to start a new
 * project. Archived projects sit behind a toggle.
 */

import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Archive, FolderKanban } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "../api/client";
import { tasks as tasksApi } from "../api/endpoints";
import { ErrorFlash } from "../components/Flash";
import { Empty, Skeletons } from "../components/Loading";
import { DueBadge, PriorityBadge, useStatusLabel } from "../components/TaskBits";
import type { TaskProject, TaskSummary } from "../api/types";

export function TasksPage() {
  const { t } = useTranslation();
  const [archived, setArchived] = useState(false);

  useEffect(() => {
    document.title = t("docTitle", { page: t("tasks.heading"), app: t("app.name") });
  }, [t]);

  const mine = useQuery({
    queryKey: ["tasks", "mine"],
    queryFn: ({ signal }) => tasksApi.mine(signal),
  });
  const projects = useQuery({
    queryKey: ["tasks", "projects", archived],
    queryFn: ({ signal }) => tasksApi.projects(archived, signal),
  });

  return (
    <>
      <h1>{t("tasks.heading")}</h1>
      <p className="mt-0 mb-5 text-muted-foreground">{t("tasks.subtitle")}</p>

      <section className="mb-8">
        <h2 className="mb-3 text-lg font-semibold">{t("tasks.myTasks")}</h2>
        <ErrorFlash error={mine.error ? errorMessage(mine.error) : null} />
        {mine.isPending ? (
          <Skeletons count={2} />
        ) : mine.data && mine.data.length > 0 ? (
          <MyTasks tasks={mine.data} />
        ) : (
          <p className="text-muted-foreground">{t("tasks.myTasksEmpty")}</p>
        )}
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="mb-0 flex-1 text-lg font-semibold">
            {archived ? t("tasks.archivedProjects") : t("tasks.projects")}
          </h2>
          <Button variant="outline" size="sm" type="button" onClick={() => setArchived(!archived)}>
            <Archive />
            {archived ? t("tasks.showActive") : t("tasks.showArchived")}
          </Button>
        </div>

        {!archived && <NewProject />}

        <ErrorFlash error={projects.error ? errorMessage(projects.error) : null} />
        {projects.isPending ? (
          <Skeletons count={3} />
        ) : projects.data && projects.data.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {projects.data.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </div>
        ) : archived ? (
          <p className="text-muted-foreground">{t("tasks.noArchived")}</p>
        ) : (
          <Empty title={t("tasks.noProjectsTitle")}>{t("tasks.noProjectsHint")}</Empty>
        )}
      </section>
    </>
  );
}

function MyTasks({ tasks }: { tasks: TaskSummary[] }) {
  const statusLabel = useStatusLabel();
  return (
    <ul className="divide-y rounded-xl border bg-card">
      {tasks.map((task) => (
        <li key={task.id}>
          <Link
            to={`/tasks/t/${task.id}`}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-accent/50"
          >
            <span className="min-w-0 flex-1 font-medium">{task.title}</span>
            <span className="text-xs text-muted-foreground">{task.project_name}</span>
            <Badge variant="outline">{statusLabel(task.status)}</Badge>
            <PriorityBadge priority={task.priority} />
            <DueBadge task={task} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ProjectCard({ project }: { project: TaskProject }) {
  const { t } = useTranslation();
  const statusLabel = useStatusLabel();
  const total =
    project.todo_count + project.in_progress_count + project.review_count + project.done_count;
  const open = total - project.done_count;
  const percent = total === 0 ? 0 : Math.round((project.done_count / total) * 100);

  return (
    <Link to={`/tasks/${project.id}`} className="block rounded-xl focus-visible:outline-2">
      <Card className="h-full transition-colors hover:border-primary/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FolderKanban className="size-4 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{project.name}</span>
            {project.archived && <Badge variant="secondary">{t("tasks.archivedBadge")}</Badge>}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {project.description && (
            <p className="mb-0 line-clamp-2 text-muted-foreground">{project.description}</p>
          )}
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>
              {statusLabel("todo")}: {project.todo_count}
            </span>
            <span>
              {statusLabel("in_progress")}: {project.in_progress_count}
            </span>
            <span>
              {statusLabel("review")}: {project.review_count}
            </span>
          </div>
          <div>
            <div className="h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
              <div className="h-full rounded-full bg-success" style={{ width: `${percent}%` }} />
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              <span>{t("tasks.doneOf", { done: project.done_count, total })}</span>
              <span>{t("tasks.openTasks", { count: open })}</span>
              {project.overdue_count > 0 && (
                <span className="font-medium text-destructive">
                  {t("tasks.overdueCount", { count: project.overdue_count })}
                </span>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

function NewProject() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const create = useMutation({
    mutationFn: () => tasksApi.createProject({ name, description, archived: false }),
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries({ queryKey: ["tasks", "projects"] });
      navigate(`/tasks/${id}`);
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) create.mutate();
  }

  return (
    <Card className="mb-4">
      <CardContent>
        <form onSubmit={onSubmit} className="grid items-end gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto]">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="project-name">{t("tasks.projectName")}</Label>
            <Input
              id="project-name"
              value={name}
              placeholder={t("tasks.projectNamePlaceholder")}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="project-description">{t("tasks.projectDescription")}</Label>
            <Input
              id="project-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={create.isPending || !name.trim()}>
            {create.isPending ? t("common.adding") : t("tasks.createProject")}
          </Button>
        </form>
        <ErrorFlash error={create.error ? errorMessage(create.error) : null} />
      </CardContent>
    </Card>
  );
}
