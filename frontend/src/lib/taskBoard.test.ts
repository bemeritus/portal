import { describe, expect, it } from "vitest";

import type { TaskStatus, TaskSummary } from "../api/types";
import { applyMove, dropIndex, isNoopMove } from "./taskBoard";

function task(id: string, status: TaskStatus, position: number): TaskSummary {
  return {
    id,
    project_id: "p",
    project_name: "P",
    title: id,
    status,
    priority: "normal",
    position,
    assignee_id: null,
    assignee_username: null,
    due_date: null,
    comment_count: 0,
    attachment_count: 0,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };
}

const board = [task("a", "todo", 0), task("b", "todo", 1), task("c", "todo", 2), task("x", "done", 0)];
const column = (tasks: TaskSummary[], status: TaskStatus) =>
  tasks.filter((t) => t.status === status).sort((p, q) => p.position - q.position).map((t) => t.id);

describe("dropIndex", () => {
  const todo = board.filter((t) => t.status === "todo");

  it("places a card above the one it was dropped on", () => {
    expect(dropIndex(todo, "x", "b")).toBe(1);
  });

  it("puts a drop below every card at the end", () => {
    expect(dropIndex(todo, "x", null)).toBe(3);
  });

  it("does not count the dragged card in its own column", () => {
    // "a" dropped above "c": the others are [b, c], so it lands at 1.
    expect(dropIndex(todo, "a", "c")).toBe(1);
  });
});

describe("isNoopMove", () => {
  const todo = board.filter((t) => t.status === "todo");

  it("is a no-op to drop a card back where it was", () => {
    expect(isNoopMove(todo, board[1], "todo", dropIndex(todo, "b", "c"))).toBe(true);
  });

  it("is a real move to change column or place", () => {
    expect(isNoopMove(todo, board[1], "done", 0)).toBe(false);
    expect(isNoopMove(todo, board[1], "todo", 0)).toBe(false);
  });
});

describe("applyMove", () => {
  it("moves a card into another column and renumbers it", () => {
    const next = applyMove(board, "b", "done", 0);
    expect(column(next, "done")).toEqual(["b", "x"]);
    expect(column(next, "todo")).toEqual(["a", "c"]);
    expect(next.find((t) => t.id === "b")?.status).toBe("done");
    expect(next.filter((t) => t.status === "done").map((t) => t.position).sort()).toEqual([0, 1]);
  });

  it("reorders inside a column", () => {
    expect(column(applyMove(board, "c", "todo", 0), "todo")).toEqual(["c", "a", "b"]);
  });

  it("clamps an index past the end", () => {
    expect(column(applyMove(board, "a", "done", 99), "done")).toEqual(["x", "a"]);
  });

  it("leaves the board alone for an unknown card", () => {
    expect(applyMove(board, "nope", "done", 0)).toBe(board);
  });
});
