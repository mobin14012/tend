use tauri::{
    menu::{
        CheckMenuItem, CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder, PredefinedMenuItem,
    },
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalSize, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow,
    Wry,
};
use tauri_plugin_autostart::ManagerExt;

use crate::{commands, database::Store};

const WIDGET_WIDTH: f64 = 76.0;
const WIDGET_HEIGHT: f64 = 76.0;
const WIDGET_EXPANDED_WIDTH: f64 = 372.0;
const WIDGET_EXPANDED_HEIGHT: f64 = 488.0;
const SCREEN_MARGIN: f64 = 8.0;

pub struct TrayMenuState {
    widget: CheckMenuItem<Wry>,
    launch_at_startup: CheckMenuItem<Wry>,
}

pub fn widget_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window("widget")
        .ok_or_else(|| "The floating widget is unavailable.".to_string())
}

pub fn main_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window("main")
        .ok_or_else(|| "The main window is unavailable.".to_string())
}

pub fn show_main_window(app: &AppHandle) -> Result<(), String> {
    let window = main_window(app)?;
    let _ = window.unminimize();
    window.show().map_err(window_error)?;
    window.set_focus().map_err(window_error)?;
    Ok(())
}

pub fn hide_main_window(app: &AppHandle) -> Result<(), String> {
    let window = main_window(app)?;
    window.hide().map_err(window_error)?;
    Ok(())
}

pub fn open_main_window(app: &AppHandle) -> Result<(), String> {
    let _ = collapse_widget(app);
    show_main_window(app)
}

pub fn restore_widget(app: &AppHandle, store: &Store) -> Result<(), String> {
    let window = widget_window(app)?;
    window.set_always_on_top(true).map_err(window_error)?;
    let settings = store.settings()?;
    let monitor = match (settings.widget_x, settings.widget_y) {
        (Some(x), Some(y)) => monitor_for_point(app, x, y),
        _ => primary_monitor(app),
    }
    .or_else(|| primary_monitor(app));
    let Some(monitor) = monitor else {
        return Err("No monitor is available for the floating widget.".to_string());
    };
    let scale = monitor.scale_factor();
    let orb_size = physical_size(WIDGET_WIDTH, WIDGET_HEIGHT, scale);
    let (x, y) = match (settings.widget_x, settings.widget_y) {
        (Some(x), Some(y)) => clamp_to_work_area(x, y, orb_size, &monitor),
        _ => default_widget_position(&monitor, orb_size),
    };

    window
        .set_size(LogicalSize::new(WIDGET_WIDTH, WIDGET_HEIGHT))
        .map_err(window_error)?;
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(window_error)?;
    window.show().map_err(window_error)?;
    window.set_always_on_top(true).map_err(window_error)?;
    let _ = store.set_widget_position(x, y);
    let _ = app.emit_to("widget", "widget:reset", ());
    Ok(())
}

pub fn apply_widget_visibility(
    app: &AppHandle,
    store: &Store,
    enabled: bool,
) -> Result<(), String> {
    if enabled {
        restore_widget(app, store)
    } else {
        let window = widget_window(app)?;
        let _ = collapse_widget(app);
        window.hide().map_err(window_error)?;
        let _ = app.emit_to("widget", "widget:reset", ());
        Ok(())
    }
}

pub fn expand_widget(app: &AppHandle) -> Result<(), String> {
    let store = app.state::<Store>();
    let window = widget_window(app)?;
    if !window.is_visible().unwrap_or(false) {
        return Ok(());
    }

    let anchor = window.outer_position().map_err(window_error)?;
    let orb_size = window.outer_size().map_err(window_error)?;
    let monitor = monitor_for_point(app, anchor.x, anchor.y)
        .or_else(|| window.current_monitor().ok().flatten())
        .or_else(|| primary_monitor(app))
        .ok_or_else(|| "No monitor is available for the floating widget.".to_string())?;
    let scale = monitor.scale_factor();
    let panel_size = physical_size(WIDGET_EXPANDED_WIDTH, WIDGET_EXPANDED_HEIGHT, scale);
    let work_area = work_area_bounds(&monitor);
    let margin = logical_to_physical(SCREEN_MARGIN, scale) as i32;

    let (anchor_x, anchor_y) = clamp_to_bounds(
        anchor.x,
        anchor.y,
        orb_size.width as i32,
        orb_size.height as i32,
        work_area,
        margin,
    );

    let right_limit = work_area.2 - margin;
    let bottom_limit = work_area.3 - margin;
    let mut x = if anchor_x + panel_size.width as i32 > right_limit {
        anchor_x + orb_size.width as i32 - panel_size.width as i32
    } else {
        anchor_x
    };
    let mut y = if anchor_y + panel_size.height as i32 > bottom_limit {
        anchor_y + orb_size.height as i32 - panel_size.height as i32
    } else {
        anchor_y
    };

    x = clamp_axis(x, work_area.0 + margin, right_limit - panel_size.width as i32);
    y = clamp_axis(y, work_area.1 + margin, bottom_limit - panel_size.height as i32);

    let _ = store.set_widget_position(anchor_x, anchor_y);
    window
        .set_size(LogicalSize::new(WIDGET_EXPANDED_WIDTH, WIDGET_EXPANDED_HEIGHT))
        .map_err(window_error)?;
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(window_error)?;
    window.set_always_on_top(true).map_err(window_error)?;
    window.set_focus().map_err(window_error)?;
    Ok(())
}

pub fn collapse_widget(app: &AppHandle) -> Result<(), String> {
    let store = app.try_state::<Store>();
    let window = widget_window(app)?;
    let settings = store.as_ref().and_then(|store| store.settings().ok());
    let (saved_x, saved_y) = match settings.and_then(|settings| {
        settings.widget_x.zip(settings.widget_y)
    }) {
        Some((x, y)) => (x, y),
        None => {
            let position = window.outer_position().map_err(window_error)?;
            (position.x, position.y)
        }
    };
    let monitor = monitor_for_point(app, saved_x, saved_y)
        .or_else(|| window.current_monitor().ok().flatten())
        .or_else(|| primary_monitor(app))
        .ok_or_else(|| "No monitor is available for the floating widget.".to_string())?;
    let scale = monitor.scale_factor();
    let orb_size = physical_size(WIDGET_WIDTH, WIDGET_HEIGHT, scale);
    let (x, y) = clamp_to_work_area(saved_x, saved_y, orb_size, &monitor);

    window
        .set_size(LogicalSize::new(WIDGET_WIDTH, WIDGET_HEIGHT))
        .map_err(window_error)?;
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(window_error)?;
    window.set_always_on_top(true).map_err(window_error)?;
    if let Some(store) = store {
        let _ = store.set_widget_position(x, y);
    }
    Ok(())
}

pub fn save_widget_position(app: &AppHandle, x: i32, y: i32) -> Result<(), String> {
    let store = app.state::<Store>();
    let window = widget_window(app)?;
    let size = window.outer_size().unwrap_or(PhysicalSize::new(76, 76));
    let monitor = monitor_for_point(app, x, y)
        .or_else(|| window.current_monitor().ok().flatten())
        .or_else(|| primary_monitor(app))
        .ok_or_else(|| "No monitor is available for the floating widget.".to_string())?;
    let (clamped_x, clamped_y) = clamp_to_work_area(x, y, size, &monitor);
    store.set_widget_position(clamped_x, clamped_y)?;
    if clamped_x != x || clamped_y != y {
        let _ = window.set_position(PhysicalPosition::new(clamped_x, clamped_y));
    }
    Ok(())
}

pub fn set_autostart(app: &AppHandle, enabled: bool) -> Result<(), String> {
    let manager = app.autolaunch();
    let result = if enabled {
        manager.enable()
    } else {
        manager.disable()
    };
    result.map_err(|error| format!("Could not update Windows startup: {error}"))
}

pub fn sync_autostart(app: &AppHandle, expected: bool) -> Result<(), String> {
    let manager = app.autolaunch();
    let enabled = manager
        .is_enabled()
        .map_err(|error| format!("Could not read Windows startup state: {error}"))?;
    if enabled != expected {
        set_autostart(app, expected)?;
    }
    Ok(())
}

pub fn create_tray(app: &AppHandle) -> Result<(), String> {
    let settings = app.state::<Store>().settings()?;

    let open_item = MenuItemBuilder::with_id("open", "Open Tend")
        .build(app)
        .map_err(menu_error)?;
    let widget_item = CheckMenuItemBuilder::with_id("widget_toggle", "Show floating widget")
        .checked(settings.widget_enabled)
        .build(app)
        .map_err(menu_error)?;
    let launch_item = CheckMenuItemBuilder::with_id("launch_toggle", "Launch at login")
        .checked(settings.launch_at_startup)
        .build(app)
        .map_err(menu_error)?;
    let separator = PredefinedMenuItem::separator(app).map_err(menu_error)?;
    let quit_item = MenuItemBuilder::with_id("quit", "Quit Tend")
        .build(app)
        .map_err(menu_error)?;
    let menu = MenuBuilder::new(app)
        .items(&[
            &open_item,
            &widget_item,
            &launch_item,
            &separator,
            &quit_item,
        ])
        .build()
        .map_err(menu_error)?;

    let widget_item_for_menu = widget_item.clone();
    let launch_item_for_menu = launch_item.clone();

    TrayIconBuilder::new()
        .icon(
            app.default_window_icon()
                .cloned()
                .ok_or_else(|| "The Tend application icon is unavailable.".to_string())?,
        )
        .tooltip("Tend — tasks within reach")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| {
            match event.id().as_ref() {
                "open" => {
                    let _ = open_main_window(app);
                }
                "widget_toggle" => {
                    let store = app.state::<Store>();
                    if let Ok(enabled) = widget_item_for_menu.is_checked() {
                        let result = store
                            .set_setting("widget_enabled", if enabled { "true" } else { "false" })
                            .and_then(|_| apply_widget_visibility(app, &store, enabled));
                        if result.is_err() {
                            let _ = widget_item_for_menu.set_checked(!enabled);
                        }
                    }
                    let _ = sync_tray(app, &store);
                    let _ = commands::publish_data(app, &store);
                }
                "launch_toggle" => {
                    let store = app.state::<Store>();
                    if let Ok(enabled) = launch_item_for_menu.is_checked() {
                        let result = set_autostart(app, enabled).and_then(|_| {
                            store.set_setting(
                                "launch_at_startup",
                                if enabled { "true" } else { "false" },
                            )
                        });
                        if result.is_err() {
                            let _ = launch_item_for_menu.set_checked(!enabled);
                        }
                    }
                    let _ = sync_tray(app, &store);
                    let _ = commands::publish_data(app, &store);
                }
                "quit" => app.exit(0),
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = open_main_window(tray.app_handle());
            }
        })
        .build(app)
        .map_err(menu_error)?;

    app.manage(TrayMenuState {
        widget: widget_item,
        launch_at_startup: launch_item,
    });
    Ok(())
}

pub fn sync_tray(app: &AppHandle, store: &Store) -> Result<(), String> {
    let Some(items) = app.try_state::<TrayMenuState>() else {
        return Ok(());
    };
    let settings = store.settings()?;
    items
        .widget
        .set_checked(settings.widget_enabled)
        .map_err(menu_error)?;
    items
        .launch_at_startup
        .set_checked(settings.launch_at_startup)
        .map_err(menu_error)?;
    Ok(())
}

pub fn notify_widget_blur(app: &AppHandle) {
    let _ = app.emit_to("widget", "widget:request-collapse", ());
}

fn monitor_for_point(app: &AppHandle, x: i32, y: i32) -> Option<Monitor> {
    let monitors = app.available_monitors().ok()?;
    if monitors.is_empty() {
        return None;
    }
    if let Some(monitor) = monitors.iter().find(|monitor| {
        let work = work_area_bounds(monitor);
        x >= work.0 && x < work.2 && y >= work.1 && y < work.3
    }) {
        return Some(monitor.clone());
    }
    monitors.into_iter().min_by_key(|monitor| {
        let work = work_area_bounds(monitor);
        distance_to_rect(x, y, work)
    })
}

fn primary_monitor(app: &AppHandle) -> Option<Monitor> {
    app.primary_monitor()
        .ok()
        .flatten()
        .or_else(|| app.available_monitors().ok().and_then(|mut list| list.pop()))
}

fn work_area_bounds(monitor: &Monitor) -> (i32, i32, i32, i32) {
    let work = monitor.work_area();
    (
        work.position.x,
        work.position.y,
        work.position.x + work.size.width as i32,
        work.position.y + work.size.height as i32,
    )
}

fn physical_size(width: f64, height: f64, scale: f64) -> PhysicalSize<u32> {
    PhysicalSize::new(
        (width * scale).round().max(1.0) as u32,
        (height * scale).round().max(1.0) as u32,
    )
}

fn logical_to_physical(value: f64, scale: f64) -> u32 {
    (value * scale).round().max(1.0) as u32
}

fn clamp_to_work_area(
    x: i32,
    y: i32,
    size: PhysicalSize<u32>,
    monitor: &Monitor,
) -> (i32, i32) {
    let bounds = work_area_bounds(monitor);
    let margin = logical_to_physical(SCREEN_MARGIN, monitor.scale_factor()) as i32;
    clamp_to_bounds(x, y, size.width as i32, size.height as i32, bounds, margin)
}

fn clamp_to_bounds(
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    work_area: (i32, i32, i32, i32),
    margin: i32,
) -> (i32, i32) {
    (
        clamp_axis(x, work_area.0 + margin, work_area.2 - margin - width),
        clamp_axis(y, work_area.1 + margin, work_area.3 - margin - height),
    )
}

fn clamp_axis(value: i32, min: i32, max: i32) -> i32 {
    if max < min {
        min
    } else {
        value.clamp(min, max)
    }
}

fn default_widget_position(monitor: &Monitor, size: PhysicalSize<u32>) -> (i32, i32) {
    let bounds = work_area_bounds(monitor);
    let margin = logical_to_physical(20.0, monitor.scale_factor()) as i32;
    (
        (bounds.2 - size.width as i32 - margin).max(bounds.0 + margin),
        (bounds.3 - size.height as i32 - margin).max(bounds.1 + margin),
    )
}

fn distance_to_rect(x: i32, y: i32, rect: (i32, i32, i32, i32)) -> i64 {
    let dx = if x < rect.0 {
        (rect.0 - x) as i64
    } else if x > rect.2 {
        (x - rect.2) as i64
    } else {
        0
    };
    let dy = if y < rect.1 {
        (rect.1 - y) as i64
    } else if y > rect.3 {
        (y - rect.3) as i64
    } else {
        0
    };
    dx * dx + dy * dy
}

fn window_error(error: tauri::Error) -> String {
    format!("Could not update the floating widget: {error}")
}

fn menu_error(error: tauri::Error) -> String {
    format!("Could not update the Tend tray menu: {error}")
}
