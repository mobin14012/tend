use std::{
    path::Path,
    sync::{Mutex, MutexGuard},
    time::Duration,
};

use chrono::{NaiveDate, SecondsFormat, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::models::{AppData, Category, Note, Priority, Settings, Task, TaskDraft, Theme};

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

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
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
CREATE INDEX IF NOT EXISTS idx_notes_updated
  ON notes(updated_at DESC);
"#;

const NOTE_CHANGED: &str =
    "This note was changed or deleted in another window. Reopen Notes to see the latest version.";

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
        let has_due_time = connection
            .prepare("PRAGMA table_info(tasks)")
            .map_err(db_error)?
            .query_map([], |row| row.get::<_, String>(1))
            .map_err(db_error)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_error)?
            .iter()
            .any(|column| column == "due_time");
        if !has_due_time {
            connection
                .execute("ALTER TABLE tasks ADD COLUMN due_time TEXT", [])
                .map_err(db_error)?;
        }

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

    pub fn notes(&self) -> Result<Vec<Note>, String> {
        let connection = self.lock()?;
        let mut statement = connection
            .prepare("SELECT id, title, body, created_at, updated_at FROM notes ORDER BY updated_at DESC, id DESC")
            .map_err(db_error)?;
        let notes = statement
            .query_map([], |row| {
                Ok(Note {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    body: row.get(2)?,
                    created_at: row.get(3)?,
                    updated_at: row.get(4)?,
                })
            })
            .map_err(db_error)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_error)?;
        Ok(notes)
    }

    pub fn save_note(
        &self,
        previous: Option<&Note>,
        title: &str,
        body: &str,
    ) -> Result<Note, String> {
        let title = title.trim();
        if title.is_empty() || title.chars().count() > 120 {
            return Err("Give the note a title of up to 120 characters.".into());
        }
        if body.chars().count() > 20_000 {
            return Err("Keep notes under 20,000 characters.".into());
        }
        let connection = self.lock()?;
        let now = now_iso();
        if let Some(note) = previous {
            let updated = connection
                .execute(
                    "UPDATE notes SET title = ?1, body = ?2, updated_at = ?3
                     WHERE id = ?4 AND title = ?5 AND body = ?6 AND updated_at = ?7",
                    params![
                        title,
                        body,
                        now,
                        note.id,
                        note.title,
                        note.body,
                        note.updated_at
                    ],
                )
                .map_err(db_error)?;
            if updated == 0 {
                return Err(NOTE_CHANGED.into());
            }
            connection
                .query_row(
                    "SELECT id, title, body, created_at, updated_at FROM notes WHERE id = ?1",
                    [&note.id],
                    |row| {
                        Ok(Note {
                            id: row.get(0)?,
                            title: row.get(1)?,
                            body: row.get(2)?,
                            created_at: row.get(3)?,
                            updated_at: row.get(4)?,
                        })
                    },
                )
                .map_err(db_error)
        } else {
            let id = Uuid::new_v4().to_string();
            connection.execute(
                "INSERT INTO notes (id, title, body, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
                params![id, title, body, now],
            ).map_err(db_error)?;
            Ok(Note {
                id,
                title: title.into(),
                body: body.into(),
                created_at: now.clone(),
                updated_at: now,
            })
        }
    }

    pub fn delete_note(&self, previous: &Note) -> Result<(), String> {
        let connection = self.lock()?;
        if connection
            .execute(
                "DELETE FROM notes WHERE id = ?1 AND title = ?2 AND body = ?3 AND updated_at = ?4",
                params![
                    previous.id,
                    previous.title,
                    previous.body,
                    previous.updated_at
                ],
            )
            .map_err(db_error)?
            == 0
        {
            return Err(NOTE_CHANGED.into());
        }
        Ok(())
    }

    pub fn voice_provider(&self) -> Result<Option<(String, String)>, String> {
        let connection = self.lock()?;
        Ok(read_setting(&connection, "speech_to_text_url")?
            .zip(read_setting(&connection, "speech_to_text_model")?))
    }

    pub fn voice_source(&self) -> Result<Option<String>, String> {
        let connection = self.lock()?;
        read_setting(&connection, "speech_to_text_source")
    }

    pub fn set_voice_source(&self, source: &str) -> Result<(), String> {
        if !matches!(source, "codex" | "saved") {
            return Err("Choose ChatGPT or a custom voice provider.".into());
        }
        let connection = self.lock()?;
        connection
            .execute(
                "INSERT INTO settings (key, value) VALUES ('speech_to_text_source', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [source],
            )
            .map_err(db_error)?;
        Ok(())
    }

    pub fn set_voice_provider(&self, url: &str, model: &str) -> Result<(), String> {
        let mut connection = self.lock()?;
        let transaction = connection.transaction().map_err(db_error)?;
        for (key, value) in [("speech_to_text_url", url), ("speech_to_text_model", model)] {
            transaction
                .execute(
                    "INSERT INTO settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    params![key, value],
                )
                .map_err(db_error)?;
        }
        transaction
            .execute(
                "INSERT INTO settings (key, value) VALUES ('speech_to_text_source', 'saved')
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [],
            )
            .map_err(db_error)?;
        transaction.commit().map_err(db_error)
    }

    pub fn clear_voice_provider(&self) -> Result<(), String> {
        let connection = self.lock()?;
        connection
            .execute(
                "DELETE FROM settings WHERE key IN ('speech_to_text_url', 'speech_to_text_model')",
                [],
            )
            .map_err(db_error)?;
        Ok(())
    }

    pub fn create_task(&self, draft: TaskDraft) -> Result<(), String> {
        let title = clean_title(&draft.title)?;
        let notes = clean_notes(&draft.notes)?;
        let connection = self.lock()?;
        let category_id = normalize_category(&connection, &draft.category_id)?;
        let due_date = normalize_due_date(&draft.due_date)?;
        let due_time = normalize_due_time(&draft.due_time, &due_date)?;
        let now = now_iso();

        connection
            .execute(
                "INSERT INTO tasks
                  (id, title, notes, completed, category_id, priority, due_date, created_at, updated_at, completed_at, due_time)
                 VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, ?7, ?7, NULL, ?8)",
                params![
                    Uuid::new_v4().to_string(),
                    title,
                    notes,
                    category_id,
                    draft.priority.as_str(),
                    due_date,
                    now,
                    due_time,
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
        let due_time = normalize_due_time(&draft.due_time, &due_date)?;
        let now = now_iso();

        let updated = connection
            .execute(
                "UPDATE tasks
                 SET title = ?1,
                     notes = ?2,
                     category_id = ?3,
                     priority = ?4,
                      due_date = ?5,
                      due_time = ?8,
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
                    due_time,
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
                     created_at, updated_at, completed_at, due_time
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
                due_time: row.get(10)?,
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
    settings.theme =
        Theme::from_db(&read_setting(connection, "theme")?.unwrap_or_else(|| "system".to_string()));
    settings.launch_at_startup = read_bool_setting(connection, "launch_at_startup", false)?;
    settings.widget_x = read_setting(connection, "widget_x")?.and_then(|value| value.parse().ok());
    settings.widget_y = read_setting(connection, "widget_y")?.and_then(|value| value.parse().ok());
    settings.voice_language = read_setting(connection, "voice_language")?
        .filter(|value| matches!(value.as_str(), "auto" | "en" | "bn"))
        .unwrap_or_else(|| "auto".into());
    settings.voice_name = read_setting(connection, "voice_name")?.unwrap_or_default();
    settings.speech_rate = read_setting(connection, "speech_rate")?
        .and_then(|value| value.parse::<f32>().ok())
        .filter(|value| (0.6..=1.5).contains(value))
        .unwrap_or(1.0);
    settings.speech_volume = read_setting(connection, "speech_volume")?
        .and_then(|value| value.parse::<f32>().ok())
        .filter(|value| (0.0..=1.0).contains(value))
        .unwrap_or(1.0);
    settings.daily_briefing = read_bool_setting(connection, "daily_briefing", false)?;
    settings.briefing_on_open = read_bool_setting(connection, "briefing_on_open", false)?;
    settings.briefing_time =
        read_setting(connection, "briefing_time")?.unwrap_or_else(|| "09:00".into());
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
        && color[1..]
            .chars()
            .all(|character| character.is_ascii_hexdigit());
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

fn normalize_due_time(
    time: &Option<String>,
    date: &Option<String>,
) -> Result<Option<String>, String> {
    let Some(time) = time.as_ref().filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    let bytes = time.as_bytes();
    if date.is_none()
        || bytes.len() != 5
        || bytes[2] != b':'
        || !bytes
            .iter()
            .enumerate()
            .all(|(index, byte)| index == 2 || byte.is_ascii_digit())
        || time[..2].parse::<u8>().unwrap_or(24) > 23
        || time[3..].parse::<u8>().unwrap_or(60) > 59
    {
        return Err("Choose a valid time with a due date.".to_string());
    }
    Ok(Some(time.clone()))
}

fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true)
}

fn db_error(error: rusqlite::Error) -> String {
    format!("Local database error: {error}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notes_survive_reopening_without_changing_tasks() {
        let path = std::env::temp_dir().join(format!("tend-notes-test-{}.sqlite3", Uuid::new_v4()));
        let store = Store::open(&path).unwrap();
        assert!(store.notes().unwrap().is_empty());
        assert!(store.save_note(None, "   ", "content").is_err());
        assert!(store.save_note(None, "Title", &"a".repeat(20_001)).is_err());
        let note = store
            .save_note(None, "  Important link  ", "https://example.com")
            .unwrap();
        assert_eq!(note.title, "Important link");
        let updated = store.save_note(Some(&note), "Updated", "new body").unwrap();
        assert_eq!(updated.body, "new body");
        assert!(store.save_note(Some(&note), "Stale", "old body").is_err());
        assert!(store.delete_note(&note).is_err());
        drop(store);

        let reopened = Store::open(&path).unwrap();
        assert_eq!(reopened.notes().unwrap()[0].title, "Updated");
        assert!(reopened.snapshot().unwrap().tasks.is_empty());
        reopened.delete_note(&updated).unwrap();
        assert!(reopened.notes().unwrap().is_empty());
        assert!(reopened.delete_note(&updated).is_err());
        assert!(reopened.save_note(Some(&updated), "Missing", "").is_err());
        drop(reopened);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn migrates_existing_tasks_and_persists_date_and_time() {
        let path = std::env::temp_dir().join(format!("tend-voice-test-{}.sqlite3", Uuid::new_v4()));
        {
            let connection = Connection::open(&path).unwrap();
            connection.execute_batch("CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, notes TEXT, completed INTEGER, category_id TEXT, priority TEXT, due_date TEXT, created_at TEXT, updated_at TEXT, completed_at TEXT); INSERT INTO tasks VALUES ('old', 'Existing task', '', 0, NULL, 'none', '2026-01-01', '2026-01-01', '2026-01-01', NULL);").unwrap();
        }
        let store = Store::open(&path).unwrap();
        assert!(!store.settings().unwrap().briefing_on_open);
        store.set_setting("briefing_on_open", "true").unwrap();
        assert!(store.settings().unwrap().briefing_on_open);
        assert!(store.voice_provider().unwrap().is_none());
        store
            .set_voice_provider(
                "http://127.0.0.1:9000/v1/audio/transcriptions",
                "local-model",
            )
            .unwrap();
        assert_eq!(store.voice_provider().unwrap().unwrap().1, "local-model");
        store.clear_voice_provider().unwrap();
        assert!(store.voice_provider().unwrap().is_none());
        assert_eq!(store.snapshot().unwrap().tasks[0].due_time, None);
        store
            .create_task(TaskDraft {
                title: "Voice task".into(),
                notes: String::new(),
                category_id: None,
                priority: Priority::None,
                due_date: Some("2025-12-31".into()),
                due_time: Some("16:00".into()),
            })
            .unwrap();
        assert_eq!(
            store
                .snapshot()
                .unwrap()
                .tasks
                .iter()
                .find(|task| task.title == "Voice task")
                .unwrap()
                .due_time
                .as_deref(),
            Some("16:00")
        );
        drop(store);
        let reopened = Store::open(&path).unwrap();
        assert!(reopened.settings().unwrap().briefing_on_open);
        assert_eq!(reopened.snapshot().unwrap().tasks.len(), 2);
        assert_eq!(
            reopened
                .snapshot()
                .unwrap()
                .tasks
                .iter()
                .find(|task| task.title == "Voice task")
                .unwrap()
                .due_date
                .as_deref(),
            Some("2025-12-31")
        );
        drop(reopened);
        let _ = std::fs::remove_file(&path);
    }
}
