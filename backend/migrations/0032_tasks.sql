-- Task manager: projects, each holding a kanban board of tasks.
--
-- Access follows the documents: any signed-in user may read and manage every
-- project and task. Deleting is the one narrower action — a task by its author
-- or an admin, a project by its creator or an admin — and that rule lives in
-- the handlers, not here.
--
-- What changed on a task is kept twice on purpose: `task_events` is the
-- task's own readable history, shown on the task page; `audit_log` is the
-- platform-wide record the admin screens read. They answer different
-- questions ("what happened to this task?" vs "what did this user do?").

CREATE TABLE task_projects (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    -- An archived project leaves the main list but keeps every task readable.
    archived    BOOLEAN NOT NULL DEFAULT FALSE,
    created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE tasks (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id  UUID NOT NULL REFERENCES task_projects(id) ON DELETE CASCADE,
    title       TEXT NOT NULL CHECK (btrim(title) <> ''),
    -- Markdown, rendered and sanitized on the server like a document answer.
    description TEXT NOT NULL DEFAULT '',
    -- The board's columns. A fixed set, so a typo can never invent a column.
    status      TEXT NOT NULL DEFAULT 'todo'
                CHECK (status IN ('todo', 'in_progress', 'review', 'done')),
    priority    TEXT NOT NULL DEFAULT 'normal'
                CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
    -- Order inside the task's column, 0 at the top. Renumbered on every move.
    position    INTEGER NOT NULL DEFAULT 0,
    assignee_id UUID REFERENCES users(id) ON DELETE SET NULL,
    -- A day, not an instant: "due Friday" means all of Friday.
    due_date    DATE,
    author_id   UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Set when the task enters `done`, cleared when it leaves.
    completed_at TIMESTAMPTZ,
    -- When the due-date reminder went out. Cleared whenever the due date
    -- changes, so a new deadline gets its own reminder.
    due_reminded_at TIMESTAMPTZ
);

CREATE INDEX tasks_board_idx ON tasks (project_id, status, position);
CREATE INDEX tasks_assignee_idx ON tasks (assignee_id) WHERE status <> 'done';
CREATE INDEX tasks_due_idx ON tasks (due_date) WHERE status <> 'done' AND due_date IS NOT NULL;

CREATE TABLE task_comments (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id    UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    -- Markdown, like the description.
    body       TEXT NOT NULL CHECK (btrim(body) <> ''),
    author_id  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX task_comments_task_idx ON task_comments (task_id, created_at);

-- Photos and clips, uploaded through `/api/media` first and attached here by
-- bare filename — the same arrangement as `work_log_media`.
CREATE TABLE task_attachments (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id       UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    kind          TEXT NOT NULL CHECK (kind IN ('image', 'video')),
    file_path     TEXT NOT NULL,
    original_name TEXT NOT NULL,
    uploaded_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX task_attachments_task_idx ON task_attachments (task_id, created_at);

-- A task points at a knowledge-base document or a work-log entry. Exactly one
-- of the two per row; the link disappears with whatever it points at.
CREATE TABLE task_links (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id     UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    document_id UUID REFERENCES documents(id) ON DELETE CASCADE,
    work_log_id UUID REFERENCES work_logs(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((document_id IS NULL) <> (work_log_id IS NULL))
);

CREATE UNIQUE INDEX task_links_document_uq ON task_links (task_id, document_id)
    WHERE document_id IS NOT NULL;
CREATE UNIQUE INDEX task_links_work_log_uq ON task_links (task_id, work_log_id)
    WHERE work_log_id IS NOT NULL;

-- The task's own history. `summary` is one English line written by the
-- server ("status: todo → done"); `actor_name` outlives the account.
CREATE TABLE task_events (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id    UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    actor_id   UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL,
    -- `created` | `updated` | `moved` | `commented` | `comment_deleted`
    -- | `attached` | `detached` | `linked` | `unlinked`. Lets the UI pick an icon without parsing text.
    kind       TEXT NOT NULL,
    summary    TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX task_events_task_idx ON task_events (task_id, created_at);
