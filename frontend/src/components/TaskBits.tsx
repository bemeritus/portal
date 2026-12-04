/**
 * Small pieces every task screen shares: the priority and due-date badges and
 * the label helpers, so the board, "my tasks" and the task page agree on how a
 * task looks.
 */

import { CalendarClock, Flag } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatDay, todayLocal } from "../format";
import type { TaskPriority, TaskStatus, TaskSummary } from "../api/types";

/** Open and past its due day. A finished task is never overdue. */
export function isOverdue(task: Pick<TaskSummary, "status" | "due_date">): boolean {
  return task.status !== "done" && task.due_date !== null && task.due_date < todayLocal();
}

const PRIORITY_CLASS: Record<TaskPriority, string> = {
  low: "text-muted-foreground",
  normal: "text-muted-foreground",
  high: "text-tag-3",
  urgent: "text-destructive",
};

export function PriorityBadge({ priority, always = false }: { priority: TaskPriority; always?: boolean }) {
  const { t } = useTranslation();
  // "Normal" is the default; on a card it is noise.
  if (priority === "normal" && !always) return null;
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", PRIORITY_CLASS[priority])}>
      <Flag className="size-3.5" aria-hidden="true" />
      {t(`tasks.priority.${priority}`)}
    </span>
  );
}

export function DueBadge({ task }: { task: Pick<TaskSummary, "status" | "due_date"> }) {
  const { t } = useTranslation();
  if (!task.due_date) return null;
  const overdue = isOverdue(task);
  const today = task.status !== "done" && task.due_date === todayLocal();
  return (
    <Badge
      variant={overdue ? "destructive" : today ? "default" : "secondary"}
      className="gap-1"
      title={overdue ? t("tasks.overdue") : today ? t("tasks.dueToday") : undefined}
    >
      <CalendarClock className="size-3.5" aria-hidden="true" />
      {formatDay(task.due_date)}
    </Badge>
  );
}

export function useStatusLabel() {
  const { t } = useTranslation();
  return (status: TaskStatus) => t(`tasks.status.${status}`);
}
