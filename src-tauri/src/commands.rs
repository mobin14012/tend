use tauri::{AppHandle, Emitter, State};

use crate::{
    database::Store,
    models::{AppData, Note, SettingsPatch, TaskDraft},
    system, transcription,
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
pub fn list_notes(store: State<'_, Store>) -> Result<Vec<Note>, String> {
    store.notes()
}

#[tauri::command]
pub fn save_note(
    store: State<'_, Store>,
    previous: Option<Note>,
    title: String,
    body: String,
) -> Result<Note, String> {
    store.save_note(previous.as_ref(), &title, &body)
}

#[tauri::command]
pub fn delete_note(store: State<'_, Store>, previous: Note) -> Result<(), String> {
    store.delete_note(&previous)
}

#[tauri::command]
pub async fn transcribe_audio(
    store: State<'_, Store>,
    audio: Vec<u8>,
    language: Option<String>,
    prompt: Option<String>,
) -> Result<String, String> {
    if std::env::var_os("SPEECH_TO_TEXT_URL").is_none()
        && store.voice_source()?.as_deref() != Some("saved")
    {
        transcription::transcribe_codex(audio).await
    } else {
        let provider = transcription::Provider::resolve(&store)?;
        transcription::transcribe(provider, audio, language, prompt).await
    }
}

#[tauri::command]
pub async fn voice_provider_status(
    store: State<'_, Store>,
) -> Result<transcription::ProviderStatus, String> {
    Ok(transcription::status(&store).await)
}

#[tauri::command]
pub async fn save_voice_provider(
    store: State<'_, Store>,
    url: String,
    model: String,
    api_key: Option<String>,
    remove_key: bool,
) -> Result<transcription::ProviderStatus, String> {
    transcription::save_provider(&store, &url, &model, api_key.as_deref(), remove_key).await
}

#[tauri::command]
pub async fn remove_voice_provider(
    store: State<'_, Store>,
) -> Result<transcription::ProviderStatus, String> {
    transcription::remove_provider(&store).await
}

#[tauri::command]
pub async fn select_codex_voice(
    store: State<'_, Store>,
) -> Result<transcription::ProviderStatus, String> {
    store.set_voice_source("codex")?;
    Ok(transcription::status(&store).await)
}

#[tauri::command]
pub fn start_codex_login() -> Result<(), String> {
    crate::codex_voice::sign_in()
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
pub fn delete_task(app: AppHandle, store: State<'_, Store>, id: String) -> Result<AppData, String> {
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
    if let Some(language) = patch.voice_language {
        if !matches!(language.as_str(), "auto" | "en" | "bn") {
            return Err("Choose a supported recognition language.".into());
        }
        store.set_setting("voice_language", &language)?;
    }
    if let Some(name) = patch.voice_name {
        if name.len() > 200 {
            return Err("Voice name is too long.".into());
        }
        store.set_setting("voice_name", &name)?;
    }
    if let Some(rate) = patch.speech_rate {
        if !rate.is_finite() || !(0.6..=1.5).contains(&rate) {
            return Err("Speech rate must be between 0.6 and 1.5.".into());
        }
        store.set_setting("speech_rate", &rate.to_string())?;
    }
    if let Some(volume) = patch.speech_volume {
        if !volume.is_finite() || !(0.0..=1.0).contains(&volume) {
            return Err("Speech volume must be between 0 and 1.".into());
        }
        store.set_setting("speech_volume", &volume.to_string())?;
    }
    if let Some(enabled) = patch.daily_briefing {
        store.set_setting("daily_briefing", if enabled { "true" } else { "false" })?;
    }
    if let Some(enabled) = patch.briefing_on_open {
        store.set_setting("briefing_on_open", if enabled { "true" } else { "false" })?;
    }
    if let Some(time) = patch.briefing_time {
        let parts: Vec<_> = time.split(':').collect();
        if parts.len() != 2
            || parts[0].len() != 2
            || parts[1].len() != 2
            || parts[0].parse::<u8>().unwrap_or(24) > 23
            || parts[1].parse::<u8>().unwrap_or(60) > 59
        {
            return Err("Choose a valid briefing time.".into());
        }
        store.set_setting("briefing_time", &time)?;
    }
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
