/**
 * Every endpoint the app calls, as one typed function each.
 *
 * Components never build URLs. That keeps the query-string encoding, the
 * `/api` prefix and the response types in one file, and it means a route
 * renamed in `backend/src/routes/` is a compile error here rather than a 404
 * discovered by clicking.
 */

import { api } from "./client";
import type {
  AnalyticsOverview,
  AuditEntry,
  Category,
  CategoryBody,
  CreateUserBody,
  DocumentBody,
  DocumentDraft,
  DocxPreview,
  DocumentSummary,
  DocumentWithBlocks,
  Lang,
  MediaUploadResponse,
  PortCheckResult,
  RevisionDetail,
  RevisionSummary,
  TaskBody,
  TaskDetail,
  TaskProject,
  TaskProjectBody,
  TaskStatus,
  TaskSummary,
  ToolGrant,
  ToolInfo,
  UploadResponse,
  User,
  Uuid,
  WorkLogBody,
  WorkLogDetail,
  WorkLogPerformer,
  WorkLogSummary,
} from "./types";

const BASE = "/api";

function query(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : "";
}

export const auth = {
  login: (username: string, password: string) =>
    api.post<User>(`${BASE}/auth/login`, { username, password }),
  logout: () => api.post<void>(`${BASE}/auth/logout`),
  /** 401 when there is no session — the caller treats that as "signed out". */
  me: (signal?: AbortSignal) => api.get<User>(`${BASE}/auth/me`, signal),
  setLanguage: (language: Lang) => api.put<User>(`${BASE}/auth/me/language`, { language }),
  /** The internal tools the caller may use (admins: all of them). */
  tools: (signal?: AbortSignal) => api.get<ToolGrant[]>(`${BASE}/auth/me/tools`, signal),
};

// The templates section owns categories and documents; its routes moved under
// `/api/templates` when sections were introduced. Everything else on these two
// objects is unchanged.
const TEMPLATES = `${BASE}/templates`;

export const categories = {
  /** The categories the caller can see at all. */
  list: (signal?: AbortSignal) => api.get<Category[]>(`${TEMPLATES}/categories`, signal),
  /** The subset they may write or edit in — what the editor's picker offers. */
  writable: (signal?: AbortSignal) =>
    api.get<Category[]>(`${TEMPLATES}/categories/writable`, signal),
  create: (body: CategoryBody) => api.post<Category>(`${TEMPLATES}/categories`, body),
  update: (id: Uuid, body: CategoryBody) => api.put<void>(`${TEMPLATES}/categories/${id}`, body),
  remove: (id: Uuid) => api.del<void>(`${TEMPLATES}/categories/${id}`),
};

export const documents = {
  list: (filters: { q?: string; category?: Uuid; status?: string }, signal?: AbortSignal) =>
    api.get<DocumentSummary[]>(
      `${TEMPLATES}/documents${query({
        q: filters.q,
        category: filters.category,
        status: filters.status,
      })}`,
      signal,
    ),
  get: (id: Uuid, signal?: AbortSignal) =>
    api.get<DocumentWithBlocks>(`${TEMPLATES}/documents/${id}`, signal),
  /** The same document as raw Markdown, for the editor. Requires EDIT. */
  draft: (id: Uuid, signal?: AbortSignal) =>
    api.get<DocumentDraft>(`${TEMPLATES}/documents/${id}/draft`, signal),
  create: (body: DocumentBody) => api.post<{ id: Uuid }>(`${TEMPLATES}/documents`, body),
  update: (id: Uuid, body: DocumentBody) => api.put<void>(`${TEMPLATES}/documents/${id}`, body),
  remove: (id: Uuid) => api.del<void>(`${TEMPLATES}/documents/${id}`),
  /**
   * Count one view and return the new total. Fetching the document does not
   * count — only the page calls this, and only when the reader clicked through
   * to the document, so refreshes and back-navigation stay out of the number.
   */
  view: (id: Uuid) => api.post<{ view_count: number }>(`${TEMPLATES}/documents/${id}/view`),
  /** This document's history, newest revision first. */
  revisions: (id: Uuid, signal?: AbortSignal) =>
    api.get<RevisionSummary[]>(`${TEMPLATES}/documents/${id}/revisions`, signal),
  /** One revision: its diff against the revision before it, and its content. */
  revision: (id: Uuid, revision: number, signal?: AbortSignal) =>
    api.get<RevisionDetail>(`${TEMPLATES}/documents/${id}/revisions/${revision}`, signal),
  /**
   * Put an older revision back. Nothing is rewound: the content is written
   * again as a new revision, whose number comes back here.
   */
  restore: (id: Uuid, revision: number) =>
    api.post<{ revision: number }>(`${TEMPLATES}/documents/${id}/revisions/${revision}/restore`),
  /** Bookmark / un-bookmark this document for the current user. */
  bookmark: (id: Uuid) => api.post<void>(`${TEMPLATES}/documents/${id}/bookmark`),
  unbookmark: (id: Uuid) => api.del<void>(`${TEMPLATES}/documents/${id}/bookmark`),
  /** Render markdown to the same sanitized HTML the doc view shows — live preview. */
  preview: (markdown: string) => api.post<{ html: string }>(`${TEMPLATES}/preview`, { markdown }),
  /** Parse a Word file into editable fields and persist its embedded images. */
  importDocx: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.upload<DocxPreview>(`${TEMPLATES}/import/docx`, form);
  },
};

export const bookmarks = {
  /** The current user's bookmarked documents, newest first. */
  list: (signal?: AbortSignal) =>
    api.get<DocumentSummary[]>(`${TEMPLATES}/bookmarks`, signal),
};

export const analytics = {
  /** The admin dashboard payload: views ranking and search gaps. */
  overview: (signal?: AbortSignal) => api.get<AnalyticsOverview>(`${BASE}/analytics`, signal),
};

export const users = {
  list: (signal?: AbortSignal) => api.get<User[]>(`${BASE}/users`, signal),
  create: (body: CreateUserBody) => api.post<{ id: Uuid }>(`${BASE}/users`, body),
  setActive: (id: Uuid, active: boolean) => api.put<void>(`${BASE}/users/${id}/active`, { active }),
  resetPassword: (id: Uuid, new_password: string) =>
    api.put<void>(`${BASE}/users/${id}/password`, { new_password }),
  toolRegistry: (signal?: AbortSignal) =>
    api.get<ToolInfo[]>(`${BASE}/users/tool-registry`, signal),
  tools: (id: Uuid, signal?: AbortSignal) =>
    api.get<ToolGrant[]>(`${BASE}/users/${id}/tools`, signal),
  setTools: (id: Uuid, grants: ToolGrant[]) =>
    api.put<ToolGrant[]>(`${BASE}/users/${id}/tools`, { grants }),
};

export const audit = {
  list: (
    filters: { target_type?: string; search?: string; limit?: number },
    signal?: AbortSignal,
  ) =>
    api.get<AuditEntry[]>(
      `${BASE}/audit${query({
        target_type: filters.target_type,
        search: filters.search,
        limit: filters.limit,
      })}`,
      signal,
    ),
};

export const uploads = {
  image: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.upload<UploadResponse>(`${BASE}/upload`, form);
  },
};

export const tools = {
  /** Asks the server to try one TCP connect to host:port. */
  portCheck: (host: string, port: number) =>
    api.post<PortCheckResult>(`${BASE}/tools/port-check`, { host, port }),
};

export const media = {
  /** Upload one photo or clip for a work-log entry; returns its kind and URL. */
  upload: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.upload<MediaUploadResponse>(`${BASE}/media`, form);
  },
};

export const worklog = {
  list: (filters: { q?: string }, signal?: AbortSignal) =>
    api.get<WorkLogSummary[]>(`${BASE}/worklog${query({ q: filters.q })}`, signal),
  get: (id: Uuid, signal?: AbortSignal) =>
    api.get<WorkLogDetail>(`${BASE}/worklog/${id}`, signal),
  /** The active accounts the editor offers as performers. */
  performers: (signal?: AbortSignal) =>
    api.get<WorkLogPerformer[]>(`${BASE}/worklog/performers`, signal),
  create: (body: WorkLogBody) => api.post<{ id: Uuid }>(`${BASE}/worklog`, body),
  update: (id: Uuid, body: WorkLogBody) => api.put<void>(`${BASE}/worklog/${id}`, body),
  remove: (id: Uuid) => api.del<void>(`${BASE}/worklog/${id}`),
};

export const tasks = {
  projects: (archived: boolean, signal?: AbortSignal) =>
    api.get<TaskProject[]>(`${BASE}/tasks/projects${query({ archived: archived ? "true" : undefined })}`, signal),
  project: (id: Uuid, signal?: AbortSignal) =>
    api.get<TaskProject>(`${BASE}/tasks/projects/${id}`, signal),
  createProject: (body: TaskProjectBody) => api.post<{ id: Uuid }>(`${BASE}/tasks/projects`, body),
  updateProject: (id: Uuid, body: TaskProjectBody) =>
    api.put<void>(`${BASE}/tasks/projects/${id}`, body),
  removeProject: (id: Uuid) => api.del<void>(`${BASE}/tasks/projects/${id}`),

  /** Every task of one project, in board order. */
  board: (projectId: Uuid, signal?: AbortSignal) =>
    api.get<TaskSummary[]>(`${BASE}/tasks/projects/${projectId}/tasks`, signal),
  /** The caller's open tasks across every active project. */
  mine: (signal?: AbortSignal) => api.get<TaskSummary[]>(`${BASE}/tasks/mine`, signal),
  /** The active accounts a task can be assigned to. */
  users: (signal?: AbortSignal) => api.get<WorkLogPerformer[]>(`${BASE}/tasks/users`, signal),

  get: (id: Uuid, signal?: AbortSignal) => api.get<TaskDetail>(`${BASE}/tasks/items/${id}`, signal),
  create: (projectId: Uuid, body: TaskBody) =>
    api.post<{ id: Uuid }>(`${BASE}/tasks/projects/${projectId}/tasks`, body),
  update: (id: Uuid, body: TaskBody) => api.put<void>(`${BASE}/tasks/items/${id}`, body),
  /** Drop a card at `index` in the `status` column. */
  move: (id: Uuid, status: TaskStatus, index: number) =>
    api.post<void>(`${BASE}/tasks/items/${id}/move`, { status, index }),
  remove: (id: Uuid) => api.del<void>(`${BASE}/tasks/items/${id}`),

  addComment: (id: Uuid, body: string) =>
    api.post<{ id: Uuid }>(`${BASE}/tasks/items/${id}/comments`, { body }),
  removeComment: (commentId: Uuid) => api.del<void>(`${BASE}/tasks/comments/${commentId}`),
  addAttachment: (id: Uuid, file: { file_path: string; kind: string; original_name: string }) =>
    api.post<{ id: Uuid }>(`${BASE}/tasks/items/${id}/attachments`, file),
  removeAttachment: (attachmentId: Uuid) =>
    api.del<void>(`${BASE}/tasks/attachments/${attachmentId}`),
  addLink: (id: Uuid, target: { document_id: Uuid } | { work_log_id: Uuid }) =>
    api.post<{ id: Uuid }>(`${BASE}/tasks/items/${id}/links`, target),
  removeLink: (linkId: Uuid) => api.del<void>(`${BASE}/tasks/links/${linkId}`),
};
