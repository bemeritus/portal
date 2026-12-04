import type { Category } from "./api/types";

/** Dates, shown the same way everywhere. */

/** A subcategory keeps its context anywhere it appears in a flat picker. */
export function categoryLabel(category: Pick<Category, "name" | "parent_name">): string {
  return category.parent_name ? `${category.parent_name} / ${category.name}` : category.name;
}

/** A date for a list or a header: local, day-level. */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/**
 * A calendar day (`YYYY-MM-DD`, e.g. a task's due date). Parsed as a *local*
 * date: `new Date("2026-12-10")` would mean UTC midnight and show the day
 * before anywhere west of Greenwich.
 */
export function formatDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m || !d) return day;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Today as `YYYY-MM-DD` in the reader's own time zone. */
export function todayLocal(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A date with the time of day, local to the reader — for a work-log entry,
 * where "when the work happened" is a moment, not just a day. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * A timestamp for the audit log, in **UTC**, with the zone written out.
 *
 * The browser's offset is not the server's, and a log that quietly shifts
 * times is worse than one that is explicit about the zone — an admin
 * correlating an entry with a server log needs them to be the same clock.
 */
export function formatUtc(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace("T", " ").slice(0, 19);
}

/**
 * The `badge-cat-N` class (N in 1…6) that gives a category its badge colour.
 *
 * Derived from the id so a category keeps the same hue on every page and
 * across reloads — no colour is stored server-side. The sum of the id's
 * character codes is as good as any hash here: the ids are UUIDs, so their
 * bytes are already uniform, and we only need six stable buckets.
 */
export function categoryTagClass(id: string): string {
  let sum = 0;
  for (let i = 0; i < id.length; i++) sum += id.charCodeAt(i);
  return `badge-cat-${(sum % 6) + 1}`;
}
