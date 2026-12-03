use tauri::{AppHandle, Emitter, State};

use crate::{
    database::Store,
    models::{AppData, SettingsPatch, TaskDraft},
    system,
};

pub fn publish_data(app: &AppHandle, store: &Store) -> Result<AppData, String> {
    let data = store.snapshot()?;
    let _ = app.emit("data:changed", &data);
    Ok(data)
}

#[tauri::command]
pub fn get_app_data(store: State<'_, Store>) -> Result<AppData, String> {
    store.snapshot()
}

#[tauri::command]
pub fn create_task(
    app: AppHandle,
    store: State<'_, Store>,
    draft: TaskDraft,
) -> Result<AppData, String> {
    store.create_task(draft)?;
    publish_data(&app, &store)
}

#[tauri::command]
pub fn update_task(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
    draft: TaskDraft,
) -> Result<AppData, String> {
    store.update_task(&id, draft)?;
    publish_data(&app, &store)
}

#[tauri::command]
pub fn set_task_completed(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
    completed: bool,
) -> Result<AppData, String> {
    store.set_task_completed(&id, completed)?;
    publish_data(&app, &store)
}

#[tauri::command]
pub fn delete_task(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
) -> Result<AppData, String> {
    store.delete_task(&id)?;
    publish_data(&app, &store)
}

#[tauri::command]
pub fn create_category(
    app: AppHandle,
    store: State<'_, Store>,
    name: String,
    color: String,
) -> Result<AppData, String> {
    store.create_category(&name, &color)?;
    publish_data(&app, &store)
}

#[tauri::command]
pub fn update_category(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
    name: String,
    color: String,
) -> Result<AppData, String> {
    store.update_category(&id, &name, &color)?;
    publish_data(&app, &store)
}

#[tauri::command]
pub fn delete_category(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
) -> Result<AppData, String> {
    store.delete_category(&id)?;
    publish_data(&app, &store)
}

#[tauri::command]
pub fn update_settings(
    app: AppHandle,
    store: State<'_, Store>,
    patch: SettingsPatch,
) -> Result<AppData, String> {
    if let Some(theme) = patch.theme {
        store.set_setting("theme", theme.as_str())?;
    }

    if let Some(launch_at_startup) = patch.launch_at_startup {
        system::set_autostart(&app, launch_at_startup)?;
        store.set_setting(
            "launch_at_startup",
            if launch_at_startup { "true" } else { "false" },
        )?;
    }

    if let Some(widget_enabled) = patch.widget_enabled {
        store.set_setting(
            "widget_enabled",
            if widget_enabled { "true" } else { "false" },
        )?;
        system::apply_widget_visibility(&app, &store, widget_enabled)?;
    }

    let _ = system::sync_tray(&app, &store);
    publish_data(&app, &store)
}

#[tauri::command]
pub fn expand_widget(app: AppHandle) -> Result<(), String> {
    system::expand_widget(&app)
}

#[tauri::command]
pub fn collapse_widget(app: AppHandle) -> Result<(), String> {
    system::collapse_widget(&app)
}

#[tauri::command]
pub fn save_widget_position(app: AppHandle, x: i32, y: i32) -> Result<(), String> {
    system::save_widget_position(&app, x, y)
}

#[tauri::command]
pub fn open_main(app: AppHandle) -> Result<(), String> {
    system::open_main_window(&app)
}

#[tauri::command]
pub fn hide_main(app: AppHandle) -> Result<(), String> {
    system::hide_main_window(&app)
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}
