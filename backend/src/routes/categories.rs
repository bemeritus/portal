//! `/api/categories` — the category CRUD (§5.3, §7 Categories).
//!
//! Any authenticated user may list and manage categories; deletion remains
//! admin-only. A nullable parent makes a category an optional subcategory.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use uuid::Uuid;

use crate::audit::{Audit, audit_now, audit_tx};
use crate::auth::{AdminUser, CurrentUser};
use crate::content::slugify;
use crate::db::AppState;
use crate::error::{ApiError, ApiResult, db_conflict, db_reference, internal};
use crate::models::Category;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/", get(list).post(create))
        // Kept for the editor's picker; with no per-category permissions every
        // category is writable, so it returns the same list.
        .route("/writable", get(list))
        .route("/{id}", post(update).put(update).delete(remove))
}

#[derive(Deserialize)]
pub struct CategoryBody {
    name: String,
    parent_id: Option<Uuid>,
    #[serde(default)]
    subcategory_names: Vec<String>,
    // Kept for clients deployed before multiple subcategories were supported.
    subcategory_name: Option<String>,
}

impl CategoryBody {
    fn normalized_subcategory_names(&self) -> Vec<String> {
        let mut names = Vec::new();
        for name in self
            .subcategory_names
            .iter()
            .map(String::as_str)
            .chain(self.subcategory_name.as_deref())
        {
            let name = name.trim();
            if !name.is_empty() && !names.iter().any(|existing| existing == name) {
                names.push(name.to_string());
            }
        }
        names
    }
}

/// Every category — any signed-in user sees them all.
async fn list(
    State(state): State<AppState>,
    CurrentUser(_user): CurrentUser,
) -> ApiResult<Json<Vec<Category>>> {
    let categories = sqlx::query_as::<_, Category>(
        "SELECT c.id, c.name, c.slug, c.parent_id, p.name AS parent_name, c.created_at
         FROM categories c
         LEFT JOIN categories p ON p.id = c.parent_id
         ORDER BY COALESCE(p.name, c.name), c.parent_id NULLS FIRST, c.name",
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|e| internal("listing categories", e))?;
    Ok(Json(categories))
}

/// FR-9: create a category. Any signed-in user may add one.
async fn create(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Json(body): Json<CategoryBody>,
) -> ApiResult<(StatusCode, Json<Category>)> {
    let name = body.name.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::BadRequest("Category name is required".into()));
    }
    let slug = slugify(&name);
    let subcategory_names = body.normalized_subcategory_names();
    if body.parent_id.is_some() && !subcategory_names.is_empty() {
        return Err(ApiError::BadRequest(
            "Choose either a parent or a new subcategory, not both".into(),
        ));
    }
    validate_parent(&state, None, body.parent_id).await?;

    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| internal("starting category creation", e))?;
    let category = sqlx::query_as::<_, Category>(
        "WITH inserted AS (
             INSERT INTO categories (name, slug, parent_id) VALUES ($1, $2, $3)
             RETURNING id, name, slug, parent_id, created_at
         )
         SELECT i.id, i.name, i.slug, i.parent_id, p.name AS parent_name, i.created_at
         FROM inserted i
         LEFT JOIN categories p ON p.id = i.parent_id",
    )
    .bind(&name)
    .bind(&slug)
    .bind(body.parent_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| {
        db_conflict(
            "creating a category",
            e,
            "A category with that name already exists",
        )
    })?;

    audit_tx(
        &mut tx,
        &user,
        Audit {
            action: "category.create",
            target_type: "category",
            target_id: Some(category.id),
            target_name: &category.name,
            details: None,
        },
    )
    .await?;

    for subcategory_name in subcategory_names {
        let subcategory_slug = slugify(&subcategory_name);
        let subcategory = sqlx::query_as::<_, Category>(
            "INSERT INTO categories (name, slug, parent_id) VALUES ($1, $2, $3)
             RETURNING id, name, slug, parent_id, $4::text AS parent_name, created_at",
        )
        .bind(&subcategory_name)
        .bind(&subcategory_slug)
        .bind(category.id)
        .bind(&category.name)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| {
            db_conflict(
                "creating a subcategory",
                e,
                "A category with that name already exists",
            )
        })?;

        audit_tx(
            &mut tx,
            &user,
            Audit {
                action: "category.create",
                target_type: "category",
                target_id: Some(subcategory.id),
                target_name: &subcategory.name,
                details: Some(format!("under {}", category.name)),
            },
        )
        .await?;
    }

    tx.commit()
        .await
        .map_err(|e| internal("committing category creation", e))?;

    Ok((StatusCode::CREATED, Json(category)))
}

/// FR-9: rename a category. Any signed-in user may edit one.
async fn update(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    Path(id): Path<Uuid>,
    Json(body): Json<CategoryBody>,
) -> ApiResult<StatusCode> {
    let name = body.name.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::BadRequest("Category name is required".into()));
    }
    let slug = slugify(&name);
    let subcategory_names = body.normalized_subcategory_names();
    if body.parent_id.is_some() && !subcategory_names.is_empty() {
        return Err(ApiError::BadRequest(
            "Choose either a parent or a new subcategory, not both".into(),
        ));
    }
    validate_parent(&state, Some(id), body.parent_id).await?;

    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| internal("starting category update", e))?;
    // The CTE carries the pre-edit row out of the same statement that
    // overwrites it, so the log can say what the name changed *from* without a
    // second read that another admin could slip an edit into.
    let previous: Option<(String, Option<Uuid>)> = sqlx::query_as(
        "WITH before AS (SELECT id, name, parent_id FROM categories WHERE id = $1)
         UPDATE categories SET name = $2, slug = $3, parent_id = $4
         FROM before WHERE categories.id = before.id
         RETURNING before.name, before.parent_id",
    )
    .bind(id)
    .bind(&name)
    .bind(&slug)
    .bind(body.parent_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| {
        db_conflict(
            "updating a category",
            e,
            "A category with that name already exists",
        )
    })?;
    // Zero rows means it was deleted meanwhile. Reporting success would leave
    // the admin looking at edits that went nowhere.
    let (old_name, old_parent_id) =
        previous.ok_or_else(|| ApiError::NotFound("That category no longer exists".into()))?;

    let mut changes = Vec::new();
    if old_name != name {
        changes.push(format!("renamed from \"{old_name}\""));
    }
    if old_parent_id != body.parent_id {
        changes.push("parent changed".into());
    }
    audit_tx(
        &mut tx,
        &user,
        Audit {
            action: "category.update",
            target_type: "category",
            target_id: Some(id),
            target_name: &name,
            details: (!changes.is_empty()).then(|| changes.join("; ")),
        },
    )
    .await?;

    for subcategory_name in subcategory_names {
        let subcategory_slug = slugify(&subcategory_name);
        let subcategory = sqlx::query_as::<_, Category>(
            "INSERT INTO categories (name, slug, parent_id) VALUES ($1, $2, $3)
             RETURNING id, name, slug, parent_id, $4::text AS parent_name, created_at",
        )
        .bind(&subcategory_name)
        .bind(&subcategory_slug)
        .bind(id)
        .bind(&name)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| {
            db_conflict(
                "adding a subcategory",
                e,
                "A category with that name already exists",
            )
        })?;
        audit_tx(
            &mut tx,
            &user,
            Audit {
                action: "category.create",
                target_type: "category",
                target_id: Some(subcategory.id),
                target_name: &subcategory.name,
                details: Some(format!("under {name}")),
            },
        )
        .await?;
    }

    tx.commit()
        .await
        .map_err(|e| internal("committing category update", e))?;
    Ok(StatusCode::NO_CONTENT)
}

/// FR-9: delete a category. Fails while documents or subcategories still
/// reference it through their `ON DELETE RESTRICT` foreign keys.
async fn remove(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    // Only the FK violation means "still has documents". Mapping *every* error
    // to that sentence told admins to go delete documents when the real cause
    // was, say, an unreachable database.
    let deleted: Option<String> =
        sqlx::query_scalar("DELETE FROM categories WHERE id = $1 RETURNING name")
            .bind(id)
            .fetch_optional(&state.pool)
            .await
            .map_err(|e| {
                db_reference(
                    "deleting a category",
                    e,
                    "Cannot delete a category that still has documents or subcategories",
                )
            })?;
    let name =
        deleted.ok_or_else(|| ApiError::NotFound("That category no longer exists".into()))?;

    // The category is gone, so this entry is now the only place its name is
    // written down — which is exactly why `target_id` carries no foreign key.
    audit_now(
        &state.pool,
        Some(admin.id),
        &admin.username,
        Audit {
            action: "category.delete",
            target_type: "category",
            target_id: Some(id),
            target_name: &name,
            details: None,
        },
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

/// Keep the hierarchy deliberately shallow: a parent must exist and itself be
/// top-level. This makes category pickers and parent filtering predictable.
async fn validate_parent(
    state: &AppState,
    category_id: Option<Uuid>,
    parent_id: Option<Uuid>,
) -> ApiResult<()> {
    let Some(parent_id) = parent_id else {
        return Ok(());
    };
    if category_id == Some(parent_id) {
        return Err(ApiError::BadRequest(
            "A category cannot be its own parent".into(),
        ));
    }

    let parent_is_top_level: bool = sqlx::query_scalar(
        "SELECT EXISTS (
             SELECT 1 FROM categories WHERE id = $1 AND parent_id IS NULL
         )",
    )
    .bind(parent_id)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| internal("validating the parent category", e))?;
    if !parent_is_top_level {
        return Err(ApiError::BadRequest(
            "Parent category must be a top-level category".into(),
        ));
    }

    if let Some(category_id) = category_id {
        let has_children: bool =
            sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM categories WHERE parent_id = $1)")
                .bind(category_id)
                .fetch_one(&state.pool)
                .await
                .map_err(|e| internal("checking category children", e))?;
        if has_children {
            return Err(ApiError::BadRequest(
                "A category with subcategories cannot become a subcategory".into(),
            ));
        }
    }

    Ok(())
}
