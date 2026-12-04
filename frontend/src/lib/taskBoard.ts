/**
 * The board's pure logic, kept out of the page so it can be tested: where a
 * drop lands, and what the board looks like once it has.
 */

import type { TaskStatus, TaskSummary } from "../api/types";

/**
 * The index a dropped card takes in `column` (its target column in board
 * order), given the card it was dropped above (`beforeId`, or `null` for the
 * end). The dragged card itself does not count, wherever it came from.
 */
export function dropIndex(column: TaskSummary[], draggedId: string, beforeId: string | null): number {
  const others = column.filter((task) => task.id !== draggedId);
  const at = beforeId ? others.findIndex((task) => task.id === beforeId) : -1;
  return at < 0 ? others.length : at;
}

/** True when the drop would leave the card exactly where it already is. */
export function isNoopMove(column: TaskSummary[], task: TaskSummary, status: TaskStatus, index: number): boolean {
  return task.status === status && column.findIndex((t) => t.id === task.id) === index;
}

/** The board with one card moved: out of its column, into `status` at `index`. */
export function applyMove(tasks: TaskSummary[], id: string, status: TaskStatus, index: number): TaskSummary[] {
  const moving = tasks.find((task) => task.id === id);
  if (!moving) return tasks;
  const target = tasks
    .filter((task) => task.status === status && task.id !== id)
    .sort((a, b) => a.position - b.position);
  target.splice(Math.min(index, target.length), 0, { ...moving, status });
  const positions = new Map(target.map((task, i) => [task.id, i]));
  return tasks.map((task) => {
    const position = positions.get(task.id);
    if (position === undefined) return task;
    return task.id === id ? { ...task, status, position } : { ...task, position };
  });
}
