/**
 * The API's contract, mirroring `backend/src/models.rs` field for field.
 *
 * These are hand-written rather than generated. If you change a struct there,
 * change it here — `npm run typecheck` will not catch a drift, because the
 * wire format is JSON and TypeScript believes whatever the annotation says.
 */

export type Uuid = string;
/** RFC 3339, always UTC — what `chrono::DateTime<Utc>` serializes to. */
export type Timestamp = string;

export type DocumentStatus = "draft" | "published";

/**
 * A user account, minus any secret material. There is no per-category
 * permission model: any signed-in user may read and manage every document, and
 * `is_admin` alone gates the admin-only screens.
 */
export interface User {
  id: Uuid;
  username: string;
  is_admin: boolean;
  is_active: boolean;
  created_at: Timestamp;
  /** UI language, saved with the user (`users.language`). */
  language: Lang;
}

/** The three UI languages; mirrors `models::Language`. */
export type Lang = "ru" | "uz" | "en";

export interface Category {
  id: Uuid;
  name: string;
  slug: string;
  parent_id: Uuid | null;
  parent_name: string | null;
  created_at: Timestamp;
}

export interface DocumentSummary {
  id: Uuid;
  title: string;
  status: string;
  category_id: Uuid;
  category_name: string;
  author_username: string;
  created_at: Timestamp;
}

/** A question with its answer already rendered and sanitized by the server. */
export interface QaBlockView {
  question: string;
  answer_html: string;
}

export interface DocumentWithBlocks {
  id: Uuid;
  title: string;
  status: string;
  category_id: Uuid;
  category_name: string;
  author_id: Uuid;
  author_username: string;
  created_at: Timestamp;
  updated_at: Timestamp;
  blocks: QaBlockView[];
  view_count: number;
  bookmarked: boolean;
}

export interface PopularDoc {
  id: Uuid;
  title: string;
  category_name: string;
  view_count: number;
}

export interface SearchMiss {
  query: string;
  count: number;
  last_at: Timestamp;
}

export interface AnalyticsOverview {
  total_documents: number;
  total_views: number;
  popular: PopularDoc[];
  search_misses: SearchMiss[];
}

/** A question with its answer as raw Markdown, for the editor. */
export interface QaBlockInput {
  question: string;
  answer: string;
}

export interface DocumentDraft {
  id: Uuid;
  title: string;
  status: string;
  category_id: Uuid;
  author_id: Uuid;
  blocks: QaBlockInput[];
}

/** Editable preview produced from a DOCX; saving remains a separate action. */
export type DocxWarning =
  | "tables_plain"
  | "title_from_filename"
  | "single_block"
  | "preamble_block"
  | "image_unresolved"
  | "image_unsafe"
  | "image_missing"
  | "image_unsupported";

export interface DocxPreview {
  title: string;
  blocks: QaBlockInput[];
  warnings: DocxWarning[];
  images_imported: number;
}

/**
 * What a revision changed, as counts and field names. The server deliberately
 * sends no wording: this page says it in the reader's language.
 */
export interface RevisionChanges {
  fields: FieldChange["field"][];
  blocks_added: number;
  blocks_removed: number;
  blocks_edited: number;
}

/** One entry in a document's history, newest first. */
export interface RevisionSummary {
  revision: number;
  kind: "created" | "edited" | "restored" | "baseline";
  restored_from: number | null;
  title: string;
  status: string;
  category_name: string | null;
  edited_by: string | null;
  edited_at: Timestamp;
  block_count: number;
  is_current: boolean;
  changes: RevisionChanges;
}

/** A change to a document field rather than to its Q&A text. */
export interface FieldChange {
  field: "title" | "status" | "category";
  old: string;
  new: string;
}

/** One line of a unified diff. For `skip`, `text` is a count of folded lines. */
export interface DiffLine {
  kind: "context" | "added" | "removed" | "skip";
  text: string;
}

export interface BlockDiff {
  kind: "unchanged" | "added" | "removed" | "changed";
  question: string;
  /** Set only when the question itself was rewritten. */
  question_old: string | null;
  lines: DiffLine[];
}

/** One revision in full: what it changed, and what it said. */
export interface RevisionDetail {
  revision: number;
  kind: RevisionSummary["kind"];
  restored_from: number | null;
  title: string;
  status: string;
  category_name: string | null;
  edited_by: string | null;
  edited_at: Timestamp;
  is_current: boolean;
  /** The revision diffed against, or null for the first one. */
  compared_to: number | null;
  fields: FieldChange[];
  blocks: BlockDiff[];
  rendered: QaBlockView[];
}

export interface AuditEntry {
  id: Uuid;
  at: Timestamp;
  actor_name: string;
  action: string;
  target_type: string;
  target_id: Uuid | null;
  target_name: string;
  details: string | null;
}

export interface UploadResponse {
  url: string;
  markdown: string;
}

// --- Server-room work log (mirrors `models.rs` work-log structs) ------------

export type MediaKind = "image" | "video";

/** A photo or clip returned by the `/api/media` upload endpoint. */
export interface MediaUploadResponse {
  kind: MediaKind;
  url: string;
  /** The bare filename to send back when attaching this file to an entry. */
  file_path: string;
  original_name: string;
}

/** An attachment as the viewer sees it, with a ready-to-use `/uploads/…` URL. */
export interface WorkLogMedia {
  id: Uuid;
  kind: MediaKind;
  url: string;
  original_name: string;
}

/** A registered user who did the work. */
export interface WorkLogPerformer {
  id: Uuid;
  username: string;
}

export interface WorkLogSummary {
  id: Uuid;
  title: string | null;
  performed_at: Timestamp;
  location: string;
  work: string;
  author_username: string | null;
  created_at: Timestamp;
  /** Every performer's name — linked accounts and external people together. */
  performers: string[];
  media_count: number;
}

export interface WorkLogDetail {
  id: Uuid;
  title: string | null;
  performed_at: Timestamp;
  location: string;
  work: string;
  reason: string | null;
  result: string | null;
  author_username: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  performers: WorkLogPerformer[];
  external_performers: string[];
  media: WorkLogMedia[];
}

/** One attachment in a create/update body. */
export interface WorkLogMediaInput {
  file_path: string;
  kind: MediaKind;
  original_name: string;
}

export interface WorkLogBody {
  title: string | null;
  /** RFC 3339; the editor sends a value it built from the datetime input. */
  performed_at: Timestamp;
  location: string;
  work: string;
  reason: string | null;
  result: string | null;
  performer_user_ids: Uuid[];
  external_performers: string[];
  media: WorkLogMediaInput[];
}

// --- Task manager (mirrors the task types in models.rs) ---------------------

/** The board's columns, in display order. */
export const TASK_STATUSES = ["todo", "in_progress", "review", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Lowest first. */
export const TASK_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/** A calendar day, `YYYY-MM-DD`. */
export type DateOnly = string;

export interface TaskProject {
  id: Uuid;
  name: string;
  description: string;
  archived: boolean;
  created_by: Uuid | null;
  created_by_username: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  todo_count: number;
  in_progress_count: number;
  review_count: number;
  done_count: number;
  overdue_count: number;
}

export interface TaskSummary {
  id: Uuid;
  project_id: Uuid;
  project_name: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  position: number;
  assignee_id: Uuid | null;
  assignee_username: string | null;
  due_date: DateOnly | null;
  comment_count: number;
  attachment_count: number;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface TaskComment {
  id: Uuid;
  body: string;
  /** Rendered and sanitized by the server. */
  body_html: string;
  author_id: Uuid | null;
  author_username: string | null;
  created_at: Timestamp;
}

export interface TaskAttachment {
  id: Uuid;
  kind: MediaKind;
  url: string;
  original_name: string;
  uploaded_by_username: string | null;
  created_at: Timestamp;
}

export interface TaskLink {
  id: Uuid;
  kind: "document" | "worklog";
  target_id: Uuid;
  label: string;
}

export interface TaskEvent {
  id: Uuid;
  actor_name: string;
  /** `created` | `updated` | `moved` | `commented` | `comment_deleted` | `attached` | `detached` | `linked` | `unlinked` */
  kind: string;
  /** One English line written by the server, e.g. "status: todo → done". */
  summary: string;
  created_at: Timestamp;
}

export interface TaskDetail extends TaskSummary {
  description: string;
  description_html: string;
  author_id: Uuid | null;
  author_username: string | null;
  completed_at: Timestamp | null;
  comments: TaskComment[];
  attachments: TaskAttachment[];
  links: TaskLink[];
  events: TaskEvent[];
}

export interface TaskProjectBody {
  name: string;
  description: string;
  archived: boolean;
}

export interface TaskBody {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_id: Uuid | null;
  due_date: DateOnly | null;
}

// --- Request bodies ---------------------------------------------------------

export interface DocumentBody {
  title: string;
  category_id: Uuid;
  status: string;
  blocks: QaBlockInput[];
}

export interface CategoryBody {
  name: string;
  parent_id: Uuid | null;
  subcategory_names?: string[];
}

export interface CreateUserBody {
  username: string;
  password: string;
  is_admin: boolean;
}

/** One TCP connect attempt, as seen from the app server. */
export interface PortCheckResult {
  host: string;
  port: number;
  resolved_ip: string;
  state: "open" | "closed" | "timeout" | "unreachable";
  elapsed_ms: number;
}

// --- Internal tools (mirrors `tool_access.rs`) -----------------------------

export type ToolKey = "port_checker" | "mail_tester" | "online_pinger" | "dns_checker" | "dc_room";
export type ToolLevel = "use" | "edit";

export interface ToolGrant {
  tool: ToolKey;
  level: ToolLevel;
}

export interface ToolInfo {
  tool: ToolKey;
  levels: ToolLevel[];
}
