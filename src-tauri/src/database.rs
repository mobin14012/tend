use std::{
    path::Path,
    sync::{Mutex, MutexGuard},
    time::Duration,
};

use chrono::{NaiveDate, SecondsFormat, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::models::{
    AppData, Category, Priority, Settings, Task, TaskDraft, Theme,
};

const SCHEMA: &str = r#"
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  completed INTEGER NOT NULL DEFAULT 0,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  priority TEXT NOT NULL DEFAULT 'none',
  due_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS _meta (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_completed_due
  ON tasks(completed, due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_category
  ON tasks(category_id);
"#;

pub struct Store {
    connection: Mutex<Connection>,
}

impl Store {
    pub fn open(path: &Path) -> Result<Self, String> {
        let mut connection = Connection::open(path)
            .map_err(|error| format!("Could not open the Tend database: {error}"))?;
        connection
            .busy_timeout(Duration::from_secs(5))
            .map_err(db_error)?;
        connection.execute_batch(SCHEMA).map_err(db_error)?;

        let initialized: Option<String> = connection
            .query_row(
                "SELECT value FROM _meta WHERE key = 'initialized'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(db_error)?;

        if initialized.is_none() {
            let transaction = connection.transaction().map_err(db_error)?;
            let now = now_iso();
            for (name, color) in [
                ("Personal", "#5EE6A8"),
                ("Work", "#7EB6FF"),
                ("Errands", "#F3BF75"),
            ] {
                transaction
                    .execute(
                        "INSERT INTO categories (id, name, color, created_at) VALUES (?1, ?2, ?3, ?4)",
                        params![Uuid::new_v4().to_string(), name, color, now],
                    )
                    .map_err(db_error)?;
            }
            transaction
                .execute(
                    "INSERT OR IGNORE INTO _meta (key, value) VALUES ('initialized', '1')",
                    [],
                )
                .map_err(db_error)?;
            transaction.commit().map_err(db_error)?;
        }

        for (key, value) in [
            ("widget_enabled", "true"),
            ("theme", "system"),
            ("launch_at_startup", "false"),
        ] {
            connection
                .execute(
                    "INSERT OR IGNORE INTO settings (key, value) VALUES (?1, ?2)",
                    params![key, value],
                )
                .map_err(db_error)?;
        }

        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    fn lock(&self) -> Result<MutexGuard<'_, Connection>, String> {
        self.connection
            .lock()
            .map_err(|_| "The local database is busy. Please try again.".to_string())
    }

    pub fn snapshot(&self) -> Result<AppData, String> {
        let connection = self.lock()?;
        let tasks = read_tasks(&connection)?;
        let categories = read_categories(&connection)?;
        let settings = read_settings(&connection)?;
        Ok(AppData {
            tasks,
            categories,
            settings,
        })
    }

    pub fn settings(&self) -> Result<Settings, String> {
        let connection = self.lock()?;
        read_settings(&connection)
    }

    pub fn create_task(&self, draft: TaskDraft) -> Result<(), String> {
        let title = clean_title(&draft.title)?;
        let notes = clean_notes(&draft.notes)?;
        let connection = self.lock()?;
        let category_id = normalize_category(&connection, &draft.category_id)?;
        let due_date = normalize_due_date(&draft.due_date)?;
        let now = now_iso();

        connection
            .execute(
                "INSERT INTO tasks
                  (id, title, notes, completed, category_id, priority, due_date, created_at, updated_at, completed_at)
                 VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, ?7, ?7, NULL)",
                params![
                    Uuid::new_v4().to_string(),
                    title,
                    notes,
                    category_id,
                    draft.priority.as_str(),
                    due_date,
                    now,
                ],
            )
            .map_err(db_error)?;

        Ok(())
    }

    pub fn update_task(&self, id: &str, draft: TaskDraft) -> Result<(), String> {
        let title = clean_title(&draft.title)?;
        let notes = clean_notes(&draft.notes)?;
        let connection = self.lock()?;
        let category_id = normalize_category(&connection, &draft.category_id)?;
        let due_date = normalize_due_date(&draft.due_date)?;
        let now = now_iso();

        let updated = connection
            .execute(
                "UPDATE tasks
                 SET title = ?1,
                     notes = ?2,
                     category_id = ?3,
                     priority = ?4,
                     due_date = ?5,
                     updated_at = ?6
                 WHERE id = ?7",
                params![
                    title,
                    notes,
                    category_id,
                    draft.priority.as_str(),
                    due_date,
                    now,
                    id,
                ],
            )
            .map_err(db_error)?;

        if updated == 0 {
            return Err("That task no longer exists.".to_string());
        }
        Ok(())
    }

    pub fn set_task_completed(&self, id: &str, completed: bool) -> Result<(), String> {
        let connection = self.lock()?;
        let now = now_iso();
        let completed_at = if completed { Some(now.clone()) } else { None };
        let updated = connection
            .execute(
                "UPDATE tasks
                 SET completed = ?1, completed_at = ?2, updated_at = ?3
                 WHERE id = ?4",
                params![i64::from(completed), completed_at, now, id],
            )
            .map_err(db_error)?;

        if updated == 0 {
            return Err("That task no longer exists.".to_string());
        }
        Ok(())
    }

    pub fn delete_task(&self, id: &str) -> Result<(), String> {
        let connection = self.lock()?;
        let removed = connection
            .execute("DELETE FROM tasks WHERE id = ?1", params![id])
            .map_err(db_error)?;
        if removed == 0 {
            return Err("That task no longer exists.".to_string());
        }
        Ok(())
    }

    pub fn create_category(&self, name: &str, color: &str) -> Result<(), String> {
        let name = clean_category_name(name)?;
        let color = clean_color(color)?;
        let connection = self.lock()?;
        connection
            .execute(
                "INSERT INTO categories (id, name, color, created_at) VALUES (?1, ?2, ?3, ?4)",
                params![Uuid::new_v4().to_string(), name, color, now_iso()],
            )
            .map_err(db_error)?;
        Ok(())
    }

    pub fn update_category(&self, id: &str, name: &str, color: &str) -> Result<(), String> {
        let name = clean_category_name(name)?;
        let color = clean_color(color)?;
        let connection = self.lock()?;
        let updated = connection
            .execute(
                "UPDATE categories SET name = ?1, color = ?2 WHERE id = ?3",
                params![name, color, id],
            )
            .map_err(db_error)?;
        if updated == 0 {
            return Err("That list no longer exists.".to_string());
        }
        Ok(())
    }

    pub fn delete_category(&self, id: &str) -> Result<(), String> {
        let connection = self.lock()?;
        let removed = connection
            .execute("DELETE FROM categories WHERE id = ?1", params![id])
            .map_err(db_error)?;
        if removed == 0 {
            return Err("That list no longer exists.".to_string());
        }
        Ok(())
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<(), String> {
        let connection = self.lock()?;
        connection
            .execute(
                "INSERT INTO settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )
            .map_err(db_error)?;
        Ok(())
    }

    pub fn set_widget_position(&self, x: i32, y: i32) -> Result<(), String> {
        let connection = self.lock()?;
        let transaction = connection.unchecked_transaction().map_err(db_error)?;
        transaction
            .execute(
                "INSERT INTO settings (key, value) VALUES ('widget_x', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![x.to_string()],
            )
            .map_err(db_error)?;
        transaction
            .execute(
                "INSERT INTO settings (key, value) VALUES ('widget_y', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![y.to_string()],
            )
            .map_err(db_error)?;
        transaction.commit().map_err(db_error)?;
        Ok(())
    }
}

fn read_tasks(connection: &Connection) -> Result<Vec<Task>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, title, notes, completed, category_id, priority, due_date,
                    created_at, updated_at, completed_at
             FROM tasks
             ORDER BY completed ASC,
                      CASE WHEN due_date IS NULL THEN 1 ELSE 0 END,
                      due_date ASC,
                      created_at DESC",
        )
        .map_err(db_error)?;

    let tasks = statement
        .query_map([], |row| {
            let priority_text: String = row.get(5)?;
            Ok(Task {
                id: row.get(0)?,
                title: row.get(1)?,
                notes: row.get(2)?,
                completed: row.get::<_, i64>(3)? != 0,
                category_id: row.get(4)?,
                priority: Priority::from_db(&priority_text),
                due_date: row.get(6)?,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
                completed_at: row.get(9)?,
            })
        })
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;

    Ok(tasks)
}

fn read_categories(connection: &Connection) -> Result<Vec<Category>, String> {
    let mut statement = connection
        .prepare("SELECT id, name, color, created_at FROM categories ORDER BY created_at ASC")
        .map_err(db_error)?;
    let categories = statement
        .query_map([], |row| {
            Ok(Category {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
                created_at: row.get(3)?,
            })
        })
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    Ok(categories)
}

fn read_settings(connection: &Connection) -> Result<Settings, String> {
    let mut settings = Settings::default();
    settings.widget_enabled = read_bool_setting(connection, "widget_enabled", true)?;
    settings.theme = Theme::from_db(
        &read_setting(connection, "theme")?.unwrap_or_else(|| "system".to_string()),
    );
    settings.launch_at_startup = read_bool_setting(connection, "launch_at_startup", false)?;
    settings.widget_x = read_setting(connection, "widget_x")?.and_then(|value| value.parse().ok());
    settings.widget_y = read_setting(connection, "widget_y")?.and_then(|value| value.parse().ok());
    Ok(settings)
}

fn read_setting(connection: &Connection, key: &str) -> Result<Option<String>, String> {
    connection
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()
        .map_err(db_error)
}

fn read_bool_setting(connection: &Connection, key: &str, fallback: bool) -> Result<bool, String> {
    Ok(read_setting(connection, key)?
        .map(|value| value == "true")
        .unwrap_or(fallback))
}

fn clean_title(value: &str) -> Result<String, String> {
    let title = value.trim();
    if title.is_empty() {
        return Err("Give this task a name first.".to_string());
    }
    if title.chars().count() > 240 {
        return Err("Keep task names under 240 characters.".to_string());
    }
    Ok(title.to_string())
}

fn clean_notes(value: &str) -> Result<String, String> {
    let notes = value.trim();
    if notes.chars().count() > 5_000 {
        return Err("Keep notes under 5,000 characters.".to_string());
    }
    Ok(notes.to_string())
}

fn clean_category_name(value: &str) -> Result<String, String> {
    let name = value.trim();
    if name.is_empty() {
        return Err("Give the list a name.".to_string());
    }
    if name.chars().count() > 40 {
        return Err("Keep list names under 40 characters.".to_string());
    }
    Ok(name.to_string())
}

fn clean_color(value: &str) -> Result<String, String> {
    let color = value.trim();
    let valid = color.len() == 7
        && color.starts_with('#')
        && color[1..].chars().all(|character| character.is_ascii_hexdigit());
    if !valid {
        return Err("Use a valid six-digit list color.".to_string());
    }
    Ok(color.to_uppercase())
}

fn normalize_category(
    connection: &Connection,
    category_id: &Option<String>,
) -> Result<Option<String>, String> {
    let Some(category_id) = category_id else {
        return Ok(None);
    };
    let category_id = category_id.trim();
    if category_id.is_empty() {
        return Ok(None);
    }
    let exists: Option<i64> = connection
        .query_row(
            "SELECT 1 FROM categories WHERE id = ?1",
            params![category_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(db_error)?;
    if exists.is_none() {
        return Err("That list no longer exists.".to_string());
    }
    Ok(Some(category_id.to_string()))
}

fn normalize_due_date(due_date: &Option<String>) -> Result<Option<String>, String> {
    let Some(due_date) = due_date else {
        return Ok(None);
    };
    let due_date = due_date.trim();
    if due_date.is_empty() {
        return Ok(None);
    }
    NaiveDate::parse_from_str(due_date, "%Y-%m-%d")
        .map_err(|_| "Use a valid due date.".to_string())?;
    Ok(Some(due_date.to_string()))
}

fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true)
}

fn db_error(error: rusqlite::Error) -> String {
    format!("Local database error: {error}")
}
