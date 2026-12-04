//! The types that cross the wire, and the permission rule that governs them.
//!
//! These are the API's contract: `frontend/src/api/types.ts` mirrors them field
//! for field. [`User`] deliberately does **not** carry the password hash — the
//! hash never leaves the server (SR-1).

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

/// A user account, minus any secret material.
///
/// There is no per-category permission model: any authenticated, active user
/// may read and manage every document. `is_admin` is the one distinction left —
/// it gates the admin-only screens (users, categories, analytics, audit log).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, FromRow)]
pub struct User {
    pub id: Uuid,
    pub username: String,
    pub is_admin: bool,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    /// UI language: `ru`, `uz` (Latin) or `en`. See [`Language`].
    pub language: String,
}

/// The three UI languages. Stored as text in `users.language`; this enum is
/// the one place that decides which strings are valid.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    Ru,
    Uz,
    En,
}

impl Language {
    pub fn as_str(self) -> &'static str {
        match self {
            Language::Ru => "ru",
            Language::Uz => "uz",
            Language::En => "en",
        }
    }

    /// The stored value; the column's CHECK keeps it valid, and anything else
    /// reads as Russian rather than failing a request.
    pub fn from_db(s: &str) -> Language {
        match s {
            "uz" => Language::Uz,
            "en" => Language::En,
            _ => Language::Ru,
        }
    }
}

/// A content category (§6.2).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, FromRow)]
pub struct Category {
    pub id: Uuid,
    pub name: String,
    pub slug: String,
    pub parent_id: Option<Uuid>,
    pub parent_name: Option<String>,
    pub created_at: DateTime<Utc>,
}

/// One row of the document list / filter view (§5.5, FR-17).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, FromRow)]
pub struct DocumentSummary {
    pub id: Uuid,
    pub title: String,
    pub status: String,
    pub category_id: Uuid,
    pub category_name: String,
    pub author_username: String,
    pub created_at: DateTime<Utc>,
}

/// A single question/answer pair, with the answer pre-rendered to sanitized
/// HTML by the server (§5.4, FR-12/FR-13).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct QaBlockView {
    pub question: String,
    /// Sanitized HTML rendered from the markdown answer.
    pub answer_html: String,
}

/// A full document plus its ordered Q&A blocks (§5.5, FR-21).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DocumentWithBlocks {
    pub id: Uuid,
    pub title: String,
    pub status: String,
    pub category_id: Uuid,
    pub category_name: String,
    pub author_id: Uuid,
    pub author_username: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub blocks: Vec<QaBlockView>,
    pub view_count: i64,
    /// Whether this viewer has bookmarked the document.
    pub bookmarked: bool,
}

/// One document as the analytics dashboard ranks it — by reads.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, FromRow)]
pub struct PopularDoc {
    pub id: Uuid,
    pub title: String,
    pub category_name: String,
    pub view_count: i64,
}

/// A search term that has come up empty, and how often — a question the
/// knowledge base cannot yet answer.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, FromRow)]
pub struct SearchMiss {
    pub query: String,
    pub count: i64,
    pub last_at: DateTime<Utc>,
}

/// Everything the admin analytics page shows, in one payload.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AnalyticsOverview {
    pub total_documents: i64,
    pub total_views: i64,
    /// Most-read documents.
    pub popular: Vec<PopularDoc>,
    /// Recent searches that found nothing, most frequent first.
    pub search_misses: Vec<SearchMiss>,
}

/// The raw (markdown) form of a document, used to populate the editor.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DocumentDraft {
    pub id: Uuid,
    pub title: String,
    pub status: String,
    pub category_id: Uuid,
    pub author_id: Uuid,
    pub blocks: Vec<QaBlockInput>,
}

/// A Q&A block as authored (question + raw markdown answer), ordered by array
/// position (§5.4, FR-14).
#[derive(Clone, Debug, PartialEq, Default, Serialize, Deserialize)]
pub struct QaBlockInput {
    pub question: String,
    pub answer: String,
}

/// A Q&A block as a revision stores it: the question and the raw markdown, in
/// display order. This is the shape frozen into `document_revisions.blocks`,
/// which is why it is deserialized from JSON as well as serialized to it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RevisionBlock {
    pub question: String,
    pub answer: String,
}

/// What a revision changed, as counts and field names rather than as a
/// sentence: the wording belongs to the client, which knows the reader's
/// language.
///
/// Computed on read from the two snapshots rather than stored, so it can never
/// drift from the content it describes.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct RevisionChanges {
    /// Which document fields moved: `title`, `status`, `category`.
    pub fields: Vec<String>,
    pub blocks_added: i64,
    pub blocks_removed: i64,
    pub blocks_edited: i64,
}

/// One entry in a document's history list.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RevisionSummary {
    pub revision: i32,
    /// `created` | `edited` | `restored` | `baseline` — see the migration.
    pub kind: String,
    pub restored_from: Option<i32>,
    pub title: String,
    pub status: String,
    /// `None` once the category has been deleted.
    pub category_name: Option<String>,
    /// `None` once the editor's account has been deleted.
    pub edited_by: Option<String>,
    pub edited_at: DateTime<Utc>,
    pub block_count: i64,
    /// Whether this is the document as it stands now.
    pub is_current: bool,
    pub changes: RevisionChanges,
}

/// One field of the document that this revision changed (title, status or
/// category) — the part of a diff that is not Q&A text.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FieldChange {
    /// `title` | `status` | `category`.
    pub field: String,
    pub old: String,
    pub new: String,
}

/// One line of a unified diff.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DiffLine {
    /// `context` | `added` | `removed` | `skip`.
    pub kind: String,
    /// The line itself, or — for `skip` — how many unchanged lines were folded
    /// away, as a bare number the client words in its own language.
    pub text: String,
}

/// How one Q&A block differs between two revisions.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct BlockDiff {
    /// `unchanged` | `added` | `removed` | `changed`.
    pub kind: String,
    /// The question as this revision has it (for `removed`, as it had it).
    pub question: String,
    /// Set only when the question itself was rewritten.
    pub question_old: Option<String>,
    /// The answer's line diff. Empty when the answer did not change; for an
    /// added or removed block, every line is an addition or a removal.
    pub lines: Vec<DiffLine>,
}

/// One revision in full: what it changed, and the content it holds.
///
/// Both halves travel together because the history page offers both views of
/// the same revision — "what changed" and "what it said" — and a reader flips
/// between them constantly.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RevisionDetail {
    pub revision: i32,
    pub kind: String,
    pub restored_from: Option<i32>,
    pub title: String,
    pub status: String,
    pub category_name: Option<String>,
    pub edited_by: Option<String>,
    pub edited_at: DateTime<Utc>,
    pub is_current: bool,
    /// The revision this one is compared against — the previous one, or `None`
    /// for the first, which has nothing behind it.
    pub compared_to: Option<i32>,
    pub fields: Vec<FieldChange>,
    pub blocks: Vec<BlockDiff>,
    /// The revision's own content, rendered for reading.
    pub rendered: Vec<QaBlockView>,
}

/// One recorded change to the platform, as the admin log shows it.
///
/// The names are the ones stored with the entry rather than looked up now, so a
/// line keeps saying what it said when it was written even after the user,
/// category or document it names has been renamed or deleted.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, FromRow)]
pub struct AuditEntry {
    pub id: Uuid,
    pub at: DateTime<Utc>,
    pub actor_name: String,
    /// `<subject>.<verb>`, e.g. `document.create`.
    pub action: String,
    pub target_type: String,
    pub target_id: Option<Uuid>,
    pub target_name: String,
    pub details: Option<String>,
}

/// Anything not exactly `"published"` is a draft. The editor sends a select's
/// value; a crafted request can send anything at all.
pub fn normalize_status(status: &str) -> String {
    match status {
        "published" => "published".to_string(),
        _ => "draft".to_string(),
    }
}

// --- Server-room work log ---------------------------------------------------
//
// Mirrors `backend/migrations/0024_worklog.sql`. A structured journal of work
// done in the server room: who, when, where, what, why, result, and media.

/// One attached photo or clip, as the viewer sees it. `url` is the server path
/// the browser fetches (`/uploads/<file>`), behind the session like every other
/// upload.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, FromRow)]
pub struct WorkLogMedia {
    pub id: Uuid,
    /// `"image"` or `"video"`.
    pub kind: String,
    pub url: String,
    pub original_name: String,
}

/// A registered user who carried out the work (the account, not the author of
/// the entry).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, FromRow)]
pub struct WorkLogPerformer {
    pub id: Uuid,
    pub username: String,
}

/// One row of the work-log list.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, FromRow)]
pub struct WorkLogSummary {
    pub id: Uuid,
    pub title: Option<String>,
    pub performed_at: DateTime<Utc>,
    pub location: String,
    pub work: String,
    pub author_username: Option<String>,
    pub created_at: DateTime<Utc>,
    /// Every performer's display name — linked usernames and external names
    /// together — so the card can name them without a request each.
    pub performers: Vec<String>,
    pub media_count: i64,
}

/// A full work-log entry: its fields plus the people and media attached.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct WorkLogDetail {
    pub id: Uuid,
    pub title: Option<String>,
    pub performed_at: DateTime<Utc>,
    pub location: String,
    pub work: String,
    pub reason: Option<String>,
    pub result: Option<String>,
    pub author_username: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Performers who have an account here.
    pub performers: Vec<WorkLogPerformer>,
    /// Performers kept as plain names (outside technicians).
    pub external_performers: Vec<String>,
    pub media: Vec<WorkLogMedia>,
}

/// One uploaded file the editor is attaching, as it comes back from the media
/// upload endpoint. `file_path` is a bare filename validated server-side before
/// it is stored.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct WorkLogMediaInput {
    pub file_path: String,
    pub kind: String,
    pub original_name: String,
}

/// The create/update body for a work-log entry.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct WorkLogBody {
    pub title: Option<String>,
    pub performed_at: DateTime<Utc>,
    pub location: String,
    pub work: String,
    pub reason: Option<String>,
    pub result: Option<String>,
    /// Accounts that did the work.
    pub performer_user_ids: Vec<Uuid>,
    /// Outside technicians, by name.
    pub external_performers: Vec<String>,
    pub media: Vec<WorkLogMediaInput>,
}

/// Only the two media kinds the schema allows; anything else is rejected.
pub fn normalize_media_kind(kind: &str) -> Option<&'static str> {
    match kind {
        "image" => Some("image"),
        "video" => Some("video"),
        _ => None,
    }
}

// --- Task manager ------------------------------------------------------------

/// The board's columns, in display order. The migration's CHECK holds the
/// same set; this is the one place the code decides which strings are valid.
pub const TASK_STATUSES: [&str; 4] = ["todo", "in_progress", "review", "done"];

/// Task priorities, lowest first.
pub const TASK_PRIORITIES: [&str; 4] = ["low", "normal", "high", "urgent"];

pub fn normalize_task_status(status: &str) -> Option<&'static str> {
    TASK_STATUSES.into_iter().find(|s| *s == status)
}

pub fn normalize_task_priority(priority: &str) -> Option<&'static str> {
    TASK_PRIORITIES.into_iter().find(|p| *p == priority)
}

/// One project with how many of its tasks sit in each column.
#[derive(Clone, Debug, Serialize, FromRow)]
pub struct TaskProject {
    pub id: Uuid,
    pub name: String,
    pub description: String,
    pub archived: bool,
    pub created_by: Option<Uuid>,
    pub created_by_username: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub todo_count: i64,
    pub in_progress_count: i64,
    pub review_count: i64,
    pub done_count: i64,
    /// Open tasks whose due date has passed.
    pub overdue_count: i64,
}

/// One card on the board, or one row of "my tasks".
#[derive(Clone, Debug, Serialize, FromRow)]
pub struct TaskSummary {
    pub id: Uuid,
    pub project_id: Uuid,
    pub project_name: String,
    pub title: String,
    pub status: String,
    pub priority: String,
    pub position: i32,
    pub assignee_id: Option<Uuid>,
    pub assignee_username: Option<String>,
    pub due_date: Option<chrono::NaiveDate>,
    pub comment_count: i64,
    pub attachment_count: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Serialize, FromRow)]
pub struct TaskComment {
    pub id: Uuid,
    pub body: String,
    /// `body` rendered and sanitized on the server.
    pub body_html: String,
    pub author_id: Option<Uuid>,
    pub author_username: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Serialize, FromRow)]
pub struct TaskAttachment {
    pub id: Uuid,
    /// `"image"` or `"video"`.
    pub kind: String,
    pub url: String,
    pub original_name: String,
    pub uploaded_by_username: Option<String>,
    pub created_at: DateTime<Utc>,
}

/// A link from a task to a document or a work-log entry.
#[derive(Clone, Debug, Serialize, FromRow)]
pub struct TaskLink {
    pub id: Uuid,
    /// `"document"` or `"worklog"`.
    pub kind: String,
    pub target_id: Uuid,
    /// The document's title, or the entry's title (its location if untitled).
    pub label: String,
}

#[derive(Clone, Debug, Serialize, FromRow)]
pub struct TaskEvent {
    pub id: Uuid,
    pub actor_name: String,
    pub kind: String,
    pub summary: String,
    pub created_at: DateTime<Utc>,
}

/// A task in full, for its own page.
#[derive(Clone, Debug, Serialize)]
pub struct TaskDetail {
    #[serde(flatten)]
    pub summary: TaskSummary,
    pub description: String,
    pub description_html: String,
    pub author_id: Option<Uuid>,
    pub author_username: Option<String>,
    pub completed_at: Option<DateTime<Utc>>,
    pub comments: Vec<TaskComment>,
    pub attachments: Vec<TaskAttachment>,
    pub links: Vec<TaskLink>,
    pub events: Vec<TaskEvent>,
}

#[derive(Debug, Deserialize)]
pub struct TaskProjectBody {
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub archived: bool,
}

/// Create and update share one body: the client always sends every field.
#[derive(Debug, Deserialize)]
pub struct TaskBody {
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub status: String,
    pub priority: String,
    pub assignee_id: Option<Uuid>,
    pub due_date: Option<chrono::NaiveDate>,
}

/// A drag on the board: the column the card lands in and its index there.
#[derive(Debug, Deserialize)]
pub struct TaskMoveBody {
    pub status: String,
    pub index: usize,
}

#[derive(Debug, Deserialize)]
pub struct TaskCommentBody {
    pub body: String,
}

#[derive(Debug, Deserialize)]
pub struct TaskAttachmentBody {
    pub file_path: String,
    pub kind: String,
    pub original_name: String,
}

/// Exactly one of the two must be set.
#[derive(Debug, Deserialize)]
pub struct TaskLinkBody {
    pub document_id: Option<Uuid>,
    pub work_log_id: Option<Uuid>,
}
