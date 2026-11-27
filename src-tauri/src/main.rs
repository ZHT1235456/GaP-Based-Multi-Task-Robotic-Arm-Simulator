#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod author;
use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .manage(author::Jobs::default())
        .invoke_handler(tauri::generate_handler![
            author::has_codex,
            author::author_graph,
            author::cancel_author
        ])
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                window.state::<author::Jobs>().cancel_all();
            }
        })
        .run(tauri::generate_context!())
        .expect("failed to start GaP Workbench");
}
