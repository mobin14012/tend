mod codex_voice;
mod commands;
mod database;
mod models;
mod system;
mod transcription;

use tauri::{Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;

use database::Store;

fn setup_error(message: impl Into<String>) -> std::io::Error {
    std::io::Error::other(message.into())
}

fn run_setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle().clone();

    let data_dir = app
        .path()
        .app_local_data_dir()
        .map_err(|error| setup_error(format!("Could not locate the Tend data folder: {error}")))?;
    std::fs::create_dir_all(&data_dir)
        .map_err(|error| setup_error(format!("Could not create the Tend data folder: {error}")))?;

    let store = Store::open(&data_dir.join("tend.sqlite3")).map_err(setup_error)?;
    app.manage(store);

    let store = app.state::<Store>();
    let settings = store.settings().map_err(setup_error)?;

    let _ = system::sync_autostart(&handle, settings.launch_at_startup);

    if settings.widget_enabled {
        let _ = system::restore_widget(&handle, &store);
    }

    let _ = system::create_tray(&handle);

    let start_in_background = std::env::args().any(|argument| argument == "--background");
    if start_in_background {
        let _ = system::hide_main_window(&handle);
    } else {
        let _ = system::show_main_window(&handle);
    }

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(
            |app, _arguments, _cwd| {
                let _ = system::open_main_window(app);
            },
        ))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--background"]),
        ))
        .setup(|app| run_setup(app))
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                } else if window.label() == "widget" {
                    api.prevent_close();
                    let app = window.app_handle();
                    let store = app.state::<Store>();
                    let _ = store.set_setting("widget_enabled", "false");
                    let _ = window.hide();
                    let _ = system::sync_tray(app, &store);
                    let _ = commands::publish_data(app, &store);
                }
            }
            WindowEvent::Focused(false) => {
                if window.label() == "widget" {
                    system::notify_widget_blur(window.app_handle());
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_data,
            commands::list_notes,
            commands::save_note,
            commands::delete_note,
            commands::transcribe_audio,
            commands::voice_provider_status,
            commands::save_voice_provider,
            commands::remove_voice_provider,
            commands::select_codex_voice,
            commands::start_codex_login,
            commands::create_task,
            commands::update_task,
            commands::set_task_completed,
            commands::delete_task,
            commands::create_category,
            commands::update_category,
            commands::delete_category,
            commands::update_settings,
            commands::expand_widget,
            commands::collapse_widget,
            commands::save_widget_position,
            commands::open_main,
            commands::hide_main,
            commands::quit_app
        ])
        .run(tauri::generate_context!())
        .expect("Tend failed to start");
}
