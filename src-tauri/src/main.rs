#![cfg_attr(
  all(not(debug_assertions), target_os = "windows"),
  windows_subsystem = "windows"
)]

use tauri::api::process::{Command, CommandEvent};

fn main() {
  tauri::Builder::default()
    .setup(|_app| {
      #[cfg(not(target_os = "android"))]
      {
        match Command::new_sidecar("local_ai_server") {
          Ok(cmd) => {
            match cmd.spawn() {
              Ok((mut rx, _child)) => {
                tauri::async_runtime::spawn(async move {
                  while let Some(event) = rx.recv().await {
                    if let CommandEvent::Stdout(line) = event {
                      println!("Local AI Server: {}", line);
                    }
                  }
                });
              }
              Err(e) => {
                eprintln!("Failed to spawn local_ai_server sidecar: {}", e);
              }
            }
          }
          Err(e) => {
            eprintln!("Failed to create local_ai_server sidecar command: {}", e);
          }
        }
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
