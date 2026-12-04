//! `/api/tasks` — the task manager: projects, each a kanban board of tasks.
//!
//! Any signed-in user may read and manage every project and task, the same rule
//! the documents follow. Deleting is narrower: a task or comment by its author,
//! a project by its creator, and anything by an admin.
//!
//! Every change to a task is written twice: as a line in `task_events` (the
//! task's own history, shown on its page) and in the platform audit log. Both
//! go in the transaction that makes the change. Telegram hears about it only
//! after that transaction commits.

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::audit::{Audit, audit_tx};
use crate::auth::CurrentUser;
use crate::content::render_markdown;
use crate::db::AppState;
use crate::error::{ApiError, ApiResult, db_conflict, db_reference, internal};
use crate::models::{
    TaskAttachment, TaskAttachmentBody, TaskBody, TaskComment, TaskCommentBody, TaskDetail,
    TaskEvent, TaskLink, TaskLinkBody, TaskMoveBody, TaskProject, TaskProjectBody, TaskSummary,
    User, WorkLogPerformer, normalize_media_kind, normalize_task_priority, normalize_task_status,
};
use crate::telegram::{TaskChange, TaskNotification};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/projects", get(list_projects).post(create_project))
        .route(
            "/projects/{id}",
            get(get_project).put(update_project).delete(remove_project),
        )
        .route(
            "/projects/{id}/tasks",
            get(list_project_tasks).post(create_task),
        )
        .route("/mine", get(my_tasks))
        .route("/users", get(assignees))
        .route(
            "/items/{id}",
            get(get_task).put(update_task).delete(remove_task),
        )
        .route("/items/{id}/move", post(move_task))
        .route("/items/{id}/comments", post(add_comment))
        .route("/items/{id}/attachments", post(add_attachment))
        .route("/items/{id}/links", post(add_link))
        .route("/comments/{id}", delete(remove_comment))
        .route("/attachments/{id}", delete(remove_attachment))
        .route("/links/{id}", delete(remove_link))
}

#[derive(Serialize)]
pub struct Created {
    id: Uuid,
}

/// "Today" for overdue counts — the portal's users are in Tashkent.
const TODAY: &str = "(now() AT TIME ZONE 'Asia/Tashkent')::date";

// --- Projects -----------------------------------------------------------------

fn project_select(filter: &str) -> String {
    format!(
        "SELECT p.id, p.name, p.description, p.archived, p.created_by,
                u.username AS created_by_username, p.created_at, p.updated_at,
                count(t.id) FILTER (WHERE t.status = 'todo') AS todo_count,
                count(t.id) FILTER (WHERE t.status = 'in_progress') AS in_progress_count,
                count(t.id) FILTER (WHERE t.status = 'review') AS review_count,
                count(t.id) FILTER (WHERE t.status = 'done') AS done_count,
                count(t.id) FILTER (WHERE t.status <> 'done' AND t.due_date < {TODAY})
                    AS overdue_count
         FROM task_projects p
         LEFT JOIN users u ON u.id = p.created_by
         LEFT JOIN tasks t ON t.project_id = p.id
         {filter}
         GROUP BY p.id, u.username"
    )
}

#[derive(Deserialize)]
pub struct ProjectListParams {
    /// `true` lists the archived projects instead of the active ones.
    #[serde(default)]
    archived: bool,
}

async fn list_projects(
    State(state): State<AppState>,
    CurrentUser(_user): CurrentUser,
    Query(params): Query<ProjectListParams>,
) -> ApiResult<Json<Vec<TaskProject>>> {
    let sql = format!(
        "{} ORDER BY p.name",
        project_select("WHERE p.archived = $1")
    );
    let projects = sqlx::query_as::<_, TaskProject>(&sql)
        .bind(params.archived)
        .fetch_all(&state.pool)
        .await
        .map_err(|e| internal("listing task projects", e))?;
    Ok(Json(projects))
}

async fn get_project(
    State(state): State<AppState>,
    CurrentUser(_user): CurrentUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<TaskProject>> {
    let sql = project_select("WHERE p.id = $1");
    let project = sqlx::query_as::<_, TaskProject>(&sql)
        .bind(id)
        .fetch_optional(&state.pool)
        .await
        .map_err(|e| internal("loading a task project", e))?
        .ok_or_else(|| ApiError::NotFound("Project not found".into()))?;
    Ok(Json(project))
}

fn clean_project(body: TaskProjectBody) -> ApiResult<TaskProjectBody> {
    let name = body.name.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::BadRequest("Project name is required".into()));
    }
    Ok(TaskProjectBody {
        name,
        description: body.description.trim().to_string(),
        archived: body.archived,
    })
}

async fn create_project(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Json(body): Json<TaskProjectBody>,
) -> ApiResult<(StatusCode, Json<Created>)> {
    let body = clean_project(body)?;
    let mut tx = begin(&state, "creating a task project").await?;

    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO task_projects (name, description, created_by)
         VALUES ($1, $2, $3) RETURNING id",
    )
    .bind(&body.name)
    .bind(&body.description)
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| {
        db_conflict(
            "creating a task project",
            e,
            "A project with that name already exists",
        )
    })?;

    audit_tx(
        &mut tx,
        &user,
        Audit {
            action: "task_project.create",
            target_type: "task_project",
            target_id: Some(id),
            target_name: &body.name,
            details: None,
        },
    )
    .await?;
    commit(tx, "creating a task project").await?;
    Ok((StatusCode::CREATED, Json(Created { id })))
}

async fn update_project(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Path(id): Path<Uuid>,
    Json(body): Json<TaskProjectBody>,
) -> ApiResult<StatusCode> {
    let body = clean_project(body)?;
    let mut tx = begin(&state, "updating a task project").await?;

    let previous: Option<(String, String, bool)> = sqlx::query_as(
        "WITH before AS (
             SELECT id, name, description, archived FROM task_projects WHERE id = $1 FOR UPDATE
         )
         UPDATE task_projects p
         SET name = $2, description = $3, archived = $4, updated_at = now()
         FROM before WHERE p.id = before.id
         RETURNING before.name, before.description, before.archived",
    )
    .bind(id)
    .bind(&body.name)
    .bind(&body.description)
    .bind(body.archived)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| {
        db_conflict(
            "updating a task project",
            e,
            "A project with that name already exists",
        )
    })?;
    let (old_name, old_description, old_archived) =
        previous.ok_or_else(|| ApiError::NotFound("Project not found".into()))?;

    let mut changes = Vec::new();
    if old_name != body.name {
        changes.push(format!("renamed from \"{old_name}\""));
    }
    if old_description != body.description {
        changes.push("description edited".to_string());
    }
    if old_archived != body.archived {
        changes.push(
            if body.archived {
                "archived"
            } else {
                "restored"
            }
            .to_string(),
        );
    }
    if !changes.is_empty() {
        audit_tx(
            &mut tx,
            &user,
            Audit {
                action: "task_project.update",
                target_type: "task_project",
                target_id: Some(id),
                target_name: &body.name,
                details: Some(changes.join("; ")),
            },
        )
        .await?;
    }
    commit(tx, "updating a task project").await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn remove_project(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let mut tx = begin(&state, "deleting a task project").await?;
    let project: Option<(String, Option<Uuid>, i64)> = sqlx::query_as(
        "SELECT p.name, p.created_by, (SELECT count(*) FROM tasks t WHERE t.project_id = p.id)
         FROM task_projects p WHERE p.id = $1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| internal("loading the task project being deleted", e))?;
    let (name, created_by, task_count) =
        project.ok_or_else(|| ApiError::NotFound("Project not found".into()))?;
    if !user.is_admin && created_by != Some(user.id) {
        return Err(ApiError::Forbidden(
            "Only the creator or an administrator can delete this project".into(),
        ));
    }

    sqlx::query("DELETE FROM task_projects WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|e| internal("deleting a task project", e))?;
    audit_tx(
        &mut tx,
        &user,
        Audit {
            action: "task_project.delete",
            target_type: "task_project",
            target_id: Some(id),
            target_name: &name,
            details: Some(format!("{task_count} task(s) deleted with it")),
        },
    )
    .await?;
    commit(tx, "deleting a task project").await?;
    Ok(StatusCode::NO_CONTENT)
}

// --- Task lists -----------------------------------------------------------------

const SUMMARY_SELECT: &str = "
    SELECT t.id, t.project_id, p.name AS project_name, t.title, t.status, t.priority,
           t.position, t.assignee_id, a.username AS assignee_username, t.due_date,
           (SELECT count(*) FROM task_comments c WHERE c.task_id = t.id) AS comment_count,
           (SELECT count(*) FROM task_attachments x WHERE x.task_id = t.id) AS attachment_count,
           t.created_at, t.updated_at
    FROM tasks t
    JOIN task_projects p ON p.id = t.project_id
    LEFT JOIN users a ON a.id = t.assignee_id";

/// Every task of one project, in board order. Boards are small enough that
/// filtering by text or assignee happens in the browser.
async fn list_project_tasks(
    State(state): State<AppState>,
    CurrentUser(_user): CurrentUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Vec<TaskSummary>>> {
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM task_projects WHERE id = $1)")
            .bind(id)
            .fetch_one(&state.pool)
            .await
            .map_err(|e| internal("checking a task project", e))?;
    if !exists {
        return Err(ApiError::NotFound("Project not found".into()));
    }
    let sql = format!(
        "{SUMMARY_SELECT} WHERE t.project_id = $1 ORDER BY t.status, t.position, t.created_at"
    );
    let tasks = sqlx::query_as::<_, TaskSummary>(&sql)
        .bind(id)
        .fetch_all(&state.pool)
        .await
        .map_err(|e| internal("listing a project's tasks", e))?;
    Ok(Json(tasks))
}

/// The caller's open tasks across every active project: most urgent first,
/// then by due date.
async fn my_tasks(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
) -> ApiResult<Json<Vec<TaskSummary>>> {
    let sql = format!(
        "{SUMMARY_SELECT}
         WHERE t.assignee_id = $1 AND t.status <> 'done' AND NOT p.archived
         ORDER BY t.due_date NULLS LAST,
                  array_position(ARRAY['urgent', 'high', 'normal', 'low'], t.priority),
                  t.created_at"
    );
    let tasks = sqlx::query_as::<_, TaskSummary>(&sql)
        .bind(user.id)
        .fetch_all(&state.pool)
        .await
        .map_err(|e| internal("listing the caller's tasks", e))?;
    Ok(Json(tasks))
}

/// Everyone a task can be given to: the active accounts.
async fn assignees(
    State(state): State<AppState>,
    CurrentUser(_user): CurrentUser,
) -> ApiResult<Json<Vec<WorkLogPerformer>>> {
    let users = sqlx::query_as::<_, WorkLogPerformer>(
        "SELECT id, username FROM users WHERE is_active = TRUE ORDER BY username",
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|e| internal("listing the users a task can be assigned to", e))?;
    Ok(Json(users))
}

// --- One task -------------------------------------------------------------------

async fn get_task(
    State(state): State<AppState>,
    CurrentUser(_user): CurrentUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<TaskDetail>> {
    let sql = format!("{SUMMARY_SELECT} WHERE t.id = $1");
    let summary = sqlx::query_as::<_, TaskSummary>(&sql)
        .bind(id)
        .fetch_optional(&state.pool)
        .await
        .map_err(|e| internal("loading a task", e))?
        .ok_or_else(|| ApiError::NotFound("Task not found".into()))?;

    #[derive(sqlx::FromRow)]
    struct Extra {
        description: String,
        author_id: Option<Uuid>,
        author_username: Option<String>,
        completed_at: Option<chrono::DateTime<chrono::Utc>>,
    }
    let extra = sqlx::query_as::<_, Extra>(
        "SELECT t.description, t.author_id, u.username AS author_username, t.completed_at
         FROM tasks t LEFT JOIN users u ON u.id = t.author_id
         WHERE t.id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| internal("loading a task's description", e))?
    .ok_or_else(|| ApiError::NotFound("Task not found".into()))?;

    let mut comments = sqlx::query_as::<_, TaskComment>(
        "SELECT c.id, c.body, '' AS body_html, c.author_id, u.username AS author_username,
                c.created_at
         FROM task_comments c LEFT JOIN users u ON u.id = c.author_id
         WHERE c.task_id = $1
         ORDER BY c.created_at",
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| internal("loading a task's comments", e))?;
    for comment in &mut comments {
        comment.body_html = render_markdown(&comment.body);
    }

    let attachments = sqlx::query_as::<_, TaskAttachment>(
        "SELECT x.id, x.kind, '/uploads/' || x.file_path AS url, x.original_name,
                u.username AS uploaded_by_username, x.created_at
         FROM task_attachments x LEFT JOIN users u ON u.id = x.uploaded_by
         WHERE x.task_id = $1
         ORDER BY x.created_at",
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| internal("loading a task's attachments", e))?;

    let links = sqlx::query_as::<_, TaskLink>(
        "SELECT l.id,
                CASE WHEN l.document_id IS NOT NULL THEN 'document' ELSE 'worklog' END AS kind,
                COALESCE(l.document_id, l.work_log_id) AS target_id,
                COALESCE(d.title, w.title, w.location) AS label
         FROM task_links l
         LEFT JOIN documents d ON d.id = l.document_id
         LEFT JOIN work_logs w ON w.id = l.work_log_id
         WHERE l.task_id = $1
         ORDER BY l.created_at",
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| internal("loading a task's links", e))?;

    let events = sqlx::query_as::<_, TaskEvent>(
        "SELECT id, actor_name, kind, summary, created_at
         FROM task_events WHERE task_id = $1
         ORDER BY created_at DESC",
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| internal("loading a task's history", e))?;

    Ok(Json(TaskDetail {
        summary,
        description_html: render_markdown(&extra.description),
        description: extra.description,
        author_id: extra.author_id,
        author_username: extra.author_username,
        completed_at: extra.completed_at,
        comments,
        attachments,
        links,
        events,
    }))
}

/// A validated create/update body.
struct CleanTask {
    title: String,
    description: String,
    status: &'static str,
    priority: &'static str,
    assignee_id: Option<Uuid>,
    due_date: Option<NaiveDate>,
}

fn clean_task(body: TaskBody) -> ApiResult<CleanTask> {
    let title = body.title.trim().to_string();
    if title.is_empty() {
        return Err(ApiError::BadRequest("Task title is required".into()));
    }
    let status = normalize_task_status(&body.status)
        .ok_or_else(|| ApiError::BadRequest("Unknown task status".into()))?;
    let priority = normalize_task_priority(&body.priority)
        .ok_or_else(|| ApiError::BadRequest("Unknown task priority".into()))?;
    Ok(CleanTask {
        title,
        description: body.description.trim().to_string(),
        status,
        priority,
        assignee_id: body.assignee_id,
        due_date: body.due_date,
    })
}

const MISSING_ASSIGNEE: &str = "The chosen user no longer exists. Reload the page and try again.";

async fn username(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    id: Option<Uuid>,
) -> ApiResult<Option<String>> {
    let Some(id) = id else { return Ok(None) };
    sqlx::query_scalar("SELECT username FROM users WHERE id = $1")
        .bind(id)
        .fetch_optional(&mut **tx)
        .await
        .map_err(|e| internal("naming a task's assignee", e))?
        .map(Some)
        .ok_or_else(|| ApiError::Conflict(MISSING_ASSIGNEE.into()))
}

async fn create_task(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Path(project_id): Path<Uuid>,
    Json(body): Json<TaskBody>,
) -> ApiResult<(StatusCode, Json<Created>)> {
    let task = clean_task(body)?;
    let mut tx = begin(&state, "creating a task").await?;

    // Locking the project row serialises concurrent adds to one board, so two
    // new cards never take the same position.
    let project: String =
        sqlx::query_scalar("SELECT name FROM task_projects WHERE id = $1 FOR UPDATE")
            .bind(project_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| internal("loading the task's project", e))?
            .ok_or_else(|| ApiError::NotFound("Project not found".into()))?;
    let assignee = username(&mut tx, task.assignee_id).await?;

    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO tasks
            (project_id, title, description, status, priority, assignee_id, due_date,
             author_id, position, completed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
                 (SELECT COALESCE(max(position) + 1, 0) FROM tasks
                  WHERE project_id = $1 AND status = $4),
                 CASE WHEN $4 = 'done' THEN now() END)
         RETURNING id",
    )
    .bind(project_id)
    .bind(&task.title)
    .bind(&task.description)
    .bind(task.status)
    .bind(task.priority)
    .bind(task.assignee_id)
    .bind(task.due_date)
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| db_reference("creating a task", e, MISSING_ASSIGNEE))?;

    record(
        &mut tx,
        &user,
        id,
        &task.title,
        "created",
        "created the task".into(),
        "task.create",
    )
    .await?;
    commit(tx, "creating a task").await?;

    if let Some(tg) = &state.telegram {
        tg.notify_task(TaskNotification {
            change: TaskChange::Created,
            task_id: id,
            title: &task.title,
            project: &project,
            status: task.status,
            priority: task.priority,
            assignee: assignee.as_deref(),
            due_date: task.due_date,
            actor: &user.username,
        });
    }
    Ok((StatusCode::CREATED, Json(Created { id })))
}

/// The task row as it stood before an edit, locked for the rest of the
/// transaction.
#[derive(sqlx::FromRow)]
struct Current {
    project_id: Uuid,
    project_name: String,
    title: String,
    description: String,
    status: String,
    priority: String,
    assignee_id: Option<Uuid>,
    assignee_username: Option<String>,
    due_date: Option<NaiveDate>,
    author_id: Option<Uuid>,
}

async fn lock_task(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>, id: Uuid) -> ApiResult<Current> {
    sqlx::query_as::<_, Current>(
        "SELECT t.project_id, p.name AS project_name, t.title, t.description, t.status,
                t.priority, t.assignee_id, a.username AS assignee_username, t.due_date,
                t.author_id
         FROM tasks t
         JOIN task_projects p ON p.id = t.project_id
         LEFT JOIN users a ON a.id = t.assignee_id
         WHERE t.id = $1
         FOR UPDATE OF t",
    )
    .bind(id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(|e| internal("loading a task", e))?
    .ok_or_else(|| ApiError::NotFound("Task not found".into()))
}

fn or_dash(value: Option<&str>) -> &str {
    value.unwrap_or("—")
}

async fn update_task(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Path(id): Path<Uuid>,
    Json(body): Json<TaskBody>,
) -> ApiResult<StatusCode> {
    let task = clean_task(body)?;
    let mut tx = begin(&state, "updating a task").await?;
    let before = lock_task(&mut tx, id).await?;
    let assignee = username(&mut tx, task.assignee_id).await?;

    let mut changes = Vec::new();
    if before.title != task.title {
        changes.push(format!("title: \"{}\" → \"{}\"", before.title, task.title));
    }
    let status_changed = before.status != task.status;
    if status_changed {
        changes.push(format!("status: {} → {}", before.status, task.status));
    }
    if before.priority != task.priority {
        changes.push(format!("priority: {} → {}", before.priority, task.priority));
    }
    let assignee_changed = before.assignee_id != task.assignee_id;
    if assignee_changed {
        changes.push(format!(
            "assignee: {} → {}",
            or_dash(before.assignee_username.as_deref()),
            or_dash(assignee.as_deref())
        ));
    }
    if before.due_date != task.due_date {
        let day = |d: Option<NaiveDate>| d.map_or("—".to_string(), |d| d.to_string());
        changes.push(format!(
            "due date: {} → {}",
            day(before.due_date),
            day(task.due_date)
        ));
    }
    if before.description != task.description {
        changes.push("description edited".to_string());
    }
    if changes.is_empty() {
        return Ok(StatusCode::NO_CONTENT);
    }

    sqlx::query(
        "UPDATE tasks SET
             title = $2, description = $3, priority = $4, assignee_id = $5, due_date = $6,
             -- A new deadline earns a new reminder.
             due_reminded_at = CASE WHEN due_date IS DISTINCT FROM $6 THEN NULL
                                    ELSE due_reminded_at END,
             -- A changed column puts the card at the bottom of its new column.
             position = CASE WHEN status = $7 THEN position ELSE
                 (SELECT COALESCE(max(position) + 1, 0) FROM tasks
                  WHERE project_id = $8 AND status = $7) END,
             completed_at = CASE WHEN $7 <> 'done' THEN NULL
                                 WHEN status = 'done' THEN completed_at
                                 ELSE now() END,
             status = $7,
             updated_at = now()
         WHERE id = $1",
    )
    .bind(id)
    .bind(&task.title)
    .bind(&task.description)
    .bind(task.priority)
    .bind(task.assignee_id)
    .bind(task.due_date)
    .bind(task.status)
    .bind(before.project_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| db_reference("updating a task", e, MISSING_ASSIGNEE))?;

    record(
        &mut tx,
        &user,
        id,
        &task.title,
        "updated",
        changes.join("; "),
        "task.update",
    )
    .await?;
    commit(tx, "updating a task").await?;

    if let Some(tg) = &state.telegram {
        let notice = |change| TaskNotification {
            change,
            task_id: id,
            title: &task.title,
            project: &before.project_name,
            status: task.status,
            priority: task.priority,
            assignee: assignee.as_deref(),
            due_date: task.due_date,
            actor: &user.username,
        };
        if status_changed {
            tg.notify_task(notice(TaskChange::Moved {
                from: &before.status,
            }));
        }
        if assignee_changed && assignee.is_some() {
            tg.notify_task(notice(TaskChange::Assigned));
        }
    }
    Ok(StatusCode::NO_CONTENT)
}

/// Drop a card at `index` in the `status` column, renumbering that column.
async fn move_task(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Path(id): Path<Uuid>,
    Json(body): Json<TaskMoveBody>,
) -> ApiResult<StatusCode> {
    let status = normalize_task_status(&body.status)
        .ok_or_else(|| ApiError::BadRequest("Unknown task status".into()))?;
    let mut tx = begin(&state, "moving a task").await?;
    let before = lock_task(&mut tx, id).await?;

    let mut column: Vec<Uuid> = sqlx::query_scalar(
        "SELECT id FROM tasks
         WHERE project_id = $1 AND status = $2 AND id <> $3
         ORDER BY position, created_at
         FOR UPDATE",
    )
    .bind(before.project_id)
    .bind(status)
    .bind(id)
    .fetch_all(&mut *tx)
    .await
    .map_err(|e| internal("loading a board column", e))?;
    column.insert(body.index.min(column.len()), id);

    sqlx::query(
        "UPDATE tasks t SET position = v.ord - 1
         FROM unnest($1::uuid[]) WITH ORDINALITY AS v(id, ord)
         WHERE t.id = v.id",
    )
    .bind(&column)
    .execute(&mut *tx)
    .await
    .map_err(|e| internal("renumbering a board column", e))?;

    let status_changed = before.status != status;
    if status_changed {
        sqlx::query(
            "UPDATE tasks SET status = $2, updated_at = now(),
                 completed_at = CASE WHEN $2 = 'done' THEN now() END
             WHERE id = $1",
        )
        .bind(id)
        .bind(status)
        .execute(&mut *tx)
        .await
        .map_err(|e| internal("moving a task to another column", e))?;
        record(
            &mut tx,
            &user,
            id,
            &before.title,
            "moved",
            format!("status: {} → {status}", before.status),
            "task.move",
        )
        .await?;
    }
    commit(tx, "moving a task").await?;

    if status_changed && let Some(tg) = &state.telegram {
        tg.notify_task(TaskNotification {
            change: TaskChange::Moved {
                from: &before.status,
            },
            task_id: id,
            title: &before.title,
            project: &before.project_name,
            status,
            priority: &before.priority,
            assignee: before.assignee_username.as_deref(),
            due_date: before.due_date,
            actor: &user.username,
        });
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn remove_task(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let mut tx = begin(&state, "deleting a task").await?;
    let before = lock_task(&mut tx, id).await?;
    if !user.is_admin && before.author_id != Some(user.id) {
        return Err(ApiError::Forbidden(
            "Only the author or an administrator can delete this task".into(),
        ));
    }
    sqlx::query("DELETE FROM tasks WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|e| internal("deleting a task", e))?;
    // The task's own history goes with it; the audit log keeps the record.
    audit_tx(
        &mut tx,
        &user,
        Audit {
            action: "task.delete",
            target_type: "task",
            target_id: Some(id),
            target_name: &before.title,
            details: Some(format!("in {}", before.project_name)),
        },
    )
    .await?;
    commit(tx, "deleting a task").await?;
    Ok(StatusCode::NO_CONTENT)
}

// --- Comments, attachments, links --------------------------------------------------

/// Lock a task for a change to one of its children and return its title.
async fn lock_title(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>, id: Uuid) -> ApiResult<String> {
    sqlx::query_scalar("SELECT title FROM tasks WHERE id = $1 FOR UPDATE")
        .bind(id)
        .fetch_optional(&mut **tx)
        .await
        .map_err(|e| internal("loading a task", e))?
        .ok_or_else(|| ApiError::NotFound("Task not found".into()))
}

async fn touch(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>, id: Uuid) -> ApiResult<()> {
    sqlx::query("UPDATE tasks SET updated_at = now() WHERE id = $1")
        .bind(id)
        .execute(&mut **tx)
        .await
        .map_err(|e| internal("touching a task", e))?;
    Ok(())
}

async fn add_comment(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Path(id): Path<Uuid>,
    Json(body): Json<TaskCommentBody>,
) -> ApiResult<(StatusCode, Json<Created>)> {
    let text = body.body.trim().to_string();
    if text.is_empty() {
        return Err(ApiError::BadRequest("Comment cannot be empty".into()));
    }
    let mut tx = begin(&state, "adding a task comment").await?;
    let title = lock_title(&mut tx, id).await?;
    let comment_id: Uuid = sqlx::query_scalar(
        "INSERT INTO task_comments (task_id, body, author_id) VALUES ($1, $2, $3) RETURNING id",
    )
    .bind(id)
    .bind(&text)
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| internal("adding a task comment", e))?;
    touch(&mut tx, id).await?;
    record(
        &mut tx,
        &user,
        id,
        &title,
        "commented",
        "added a comment".into(),
        "task.comment",
    )
    .await?;
    commit(tx, "adding a task comment").await?;
    Ok((StatusCode::CREATED, Json(Created { id: comment_id })))
}

async fn remove_comment(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Path(comment_id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let mut tx = begin(&state, "deleting a task comment").await?;
    let found: Option<(Uuid, Option<Uuid>)> =
        sqlx::query_as("SELECT task_id, author_id FROM task_comments WHERE id = $1")
            .bind(comment_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| internal("loading a task comment", e))?;
    let (task_id, author_id) =
        found.ok_or_else(|| ApiError::NotFound("Comment not found".into()))?;
    if !user.is_admin && author_id != Some(user.id) {
        return Err(ApiError::Forbidden(
            "Only the author or an administrator can delete this comment".into(),
        ));
    }
    let title = lock_title(&mut tx, task_id).await?;
    sqlx::query("DELETE FROM task_comments WHERE id = $1")
        .bind(comment_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| internal("deleting a task comment", e))?;
    record(
        &mut tx,
        &user,
        task_id,
        &title,
        "comment_deleted",
        "deleted a comment".into(),
        "task.comment_delete",
    )
    .await?;
    commit(tx, "deleting a task comment").await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn add_attachment(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Path(id): Path<Uuid>,
    Json(body): Json<TaskAttachmentBody>,
) -> ApiResult<(StatusCode, Json<Created>)> {
    let kind = normalize_media_kind(&body.kind)
        .ok_or_else(|| ApiError::BadRequest("Unknown media kind".into()))?;
    // A bare filename under the uploads directory, as `/api/media` returned
    // it. Refusing separators and `..` keeps a crafted body from pointing a
    // row at a file elsewhere.
    let file_path = body.file_path.trim().to_string();
    if file_path.is_empty()
        || file_path.contains('/')
        || file_path.contains('\\')
        || file_path.contains("..")
    {
        return Err(ApiError::BadRequest("Invalid media reference".into()));
    }
    let original_name = body.original_name.trim().to_string();

    let mut tx = begin(&state, "attaching a file to a task").await?;
    let title = lock_title(&mut tx, id).await?;
    let attachment_id: Uuid = sqlx::query_scalar(
        "INSERT INTO task_attachments (task_id, kind, file_path, original_name, uploaded_by)
         VALUES ($1, $2, $3, $4, $5) RETURNING id",
    )
    .bind(id)
    .bind(kind)
    .bind(&file_path)
    .bind(&original_name)
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| internal("attaching a file to a task", e))?;
    touch(&mut tx, id).await?;
    record(
        &mut tx,
        &user,
        id,
        &title,
        "attached",
        format!("attached \"{original_name}\""),
        "task.attach",
    )
    .await?;
    commit(tx, "attaching a file to a task").await?;
    Ok((StatusCode::CREATED, Json(Created { id: attachment_id })))
}

async fn remove_attachment(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Path(attachment_id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let mut tx = begin(&state, "removing a task attachment").await?;
    let found: Option<(Uuid, String)> =
        sqlx::query_as("SELECT task_id, original_name FROM task_attachments WHERE id = $1")
            .bind(attachment_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| internal("loading a task attachment", e))?;
    let (task_id, original_name) =
        found.ok_or_else(|| ApiError::NotFound("Attachment not found".into()))?;
    let title = lock_title(&mut tx, task_id).await?;
    sqlx::query("DELETE FROM task_attachments WHERE id = $1")
        .bind(attachment_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| internal("removing a task attachment", e))?;
    touch(&mut tx, task_id).await?;
    record(
        &mut tx,
        &user,
        task_id,
        &title,
        "detached",
        format!("removed \"{original_name}\""),
        "task.detach",
    )
    .await?;
    commit(tx, "removing a task attachment").await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn add_link(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Path(id): Path<Uuid>,
    Json(body): Json<TaskLinkBody>,
) -> ApiResult<(StatusCode, Json<Created>)> {
    let (document_id, work_log_id) = match (body.document_id, body.work_log_id) {
        (Some(d), None) => (Some(d), None),
        (None, Some(w)) => (None, Some(w)),
        _ => {
            return Err(ApiError::BadRequest(
                "Link either a document or a work-log entry".into(),
            ));
        }
    };
    let mut tx = begin(&state, "linking a task").await?;
    let title = lock_title(&mut tx, id).await?;
    let label: Option<String> = sqlx::query_scalar(
        "SELECT COALESCE(
             (SELECT title FROM documents WHERE id = $1),
             (SELECT COALESCE(title, location) FROM work_logs WHERE id = $2))",
    )
    .bind(document_id)
    .bind(work_log_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| internal("naming a task link's target", e))?;
    let label =
        label.ok_or_else(|| ApiError::NotFound("The linked item no longer exists".into()))?;

    let link_id: Uuid = sqlx::query_scalar(
        "INSERT INTO task_links (task_id, document_id, work_log_id) VALUES ($1, $2, $3)
         RETURNING id",
    )
    .bind(id)
    .bind(document_id)
    .bind(work_log_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| db_conflict("linking a task", e, "That link already exists"))?;
    touch(&mut tx, id).await?;
    let what = if document_id.is_some() {
        "document"
    } else {
        "work-log entry"
    };
    record(
        &mut tx,
        &user,
        id,
        &title,
        "linked",
        format!("linked {what} \"{label}\""),
        "task.link",
    )
    .await?;
    commit(tx, "linking a task").await?;
    Ok((StatusCode::CREATED, Json(Created { id: link_id })))
}

async fn remove_link(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Path(link_id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let mut tx = begin(&state, "removing a task link").await?;
    let found: Option<(Uuid, Option<String>)> = sqlx::query_as(
        "SELECT l.task_id, COALESCE(d.title, w.title, w.location)
         FROM task_links l
         LEFT JOIN documents d ON d.id = l.document_id
         LEFT JOIN work_logs w ON w.id = l.work_log_id
         WHERE l.id = $1",
    )
    .bind(link_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| internal("loading a task link", e))?;
    let (task_id, label) = found.ok_or_else(|| ApiError::NotFound("Link not found".into()))?;
    let title = lock_title(&mut tx, task_id).await?;
    sqlx::query("DELETE FROM task_links WHERE id = $1")
        .bind(link_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| internal("removing a task link", e))?;
    touch(&mut tx, task_id).await?;
    record(
        &mut tx,
        &user,
        task_id,
        &title,
        "unlinked",
        format!("unlinked \"{}\"", label.unwrap_or_default()),
        "task.unlink",
    )
    .await?;
    commit(tx, "removing a task link").await?;
    Ok(StatusCode::NO_CONTENT)
}

// --- Helpers ----------------------------------------------------------------------

async fn begin(
    state: &AppState,
    context: &str,
) -> ApiResult<sqlx::Transaction<'static, sqlx::Postgres>> {
    state
        .pool
        .begin()
        .await
        .map_err(|e| internal(&format!("opening a transaction for {context}"), e))
}

async fn commit(tx: sqlx::Transaction<'_, sqlx::Postgres>, context: &str) -> ApiResult<()> {
    tx.commit()
        .await
        .map_err(|e| internal(&format!("committing {context}"), e))
}

/// Write one change to the task's history and to the audit log, inside the
/// transaction that makes it.
async fn record(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user: &User,
    task_id: Uuid,
    task_title: &str,
    kind: &str,
    summary: String,
    action: &str,
) -> ApiResult<()> {
    sqlx::query(
        "INSERT INTO task_events (task_id, actor_id, actor_name, kind, summary)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(task_id)
    .bind(user.id)
    .bind(&user.username)
    .bind(kind)
    .bind(&summary)
    .execute(&mut **tx)
    .await
    .map_err(|e| internal("recording a task's history", e))?;
    audit_tx(
        tx,
        user,
        Audit {
            action,
            target_type: "task",
            target_id: Some(task_id),
            target_name: task_title,
            details: Some(summary),
        },
    )
    .await
}
