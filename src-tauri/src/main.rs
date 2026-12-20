// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod menu;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::fs::{self, File};
use std::io::Write;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

fn main() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .menu(menu::build)
    .on_menu_event(menu::handle_event)
    .invoke_handler(tauri::generate_handler![read_file_base64, write_file_base64])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}

/// 读取文件并以标准 Base64 返回。
///
/// 文件加解密逻辑位于前端（`app/lib/crypto`），Rust 侧只负责可靠的本地文件读写，
/// 这样浏览器预览、单元测试与桌面端可以使用同一套算法实现。
#[tauri::command]
fn read_file_base64(path: String) -> Result<String, String> {
  let bytes = fs::read(&path).map_err(|error| format!("无法读取文件 {path}：{error}"))?;

  Ok(STANDARD.encode(bytes))
}

/// 将前端传入的标准 Base64 内容原子写入目标路径。
#[tauri::command]
fn write_file_base64(path: String, contents: String) -> Result<(), String> {
  let bytes = STANDARD
    .decode(contents.as_bytes())
    .map_err(|error| format!("无效的文件内容：{error}"))?;

  write_bytes_atomic(Path::new(&path), &bytes)
    .map_err(|error| format!("无法写入文件 {path}：{error}"))
}

fn write_bytes_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
  let file_name = path.file_name().ok_or_else(|| {
    std::io::Error::new(std::io::ErrorKind::InvalidInput, "保存路径缺少文件名")
  })?;

  let parent = path
    .parent()
    .filter(|parent| !parent.as_os_str().is_empty())
    .unwrap_or_else(|| Path::new("."));

  if !parent.is_dir() {
    return Err(std::io::Error::new(
      std::io::ErrorKind::NotFound,
      "保存目录不存在",
    ));
  }

  let nonce = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|duration| duration.as_nanos())
    .unwrap_or_default();
  let temp_path = parent.join(format!(
    ".{}.{}.{}.tmp",
    file_name.to_string_lossy(),
    std::process::id(),
    nonce
  ));

  let result = (|| {
    let mut file = File::create(&temp_path)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);

    // `std::fs::rename` 在 Windows 上使用 MoveFileExW(MOVEFILE_REPLACE_EXISTING)，
    // 可以原子替换已存在的目标文件。
    fs::rename(&temp_path, path)
  })();

  if result.is_err() {
    let _ = fs::remove_file(&temp_path);
  }

  result
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::time::{SystemTime, UNIX_EPOCH};

  fn temp_dir(prefix: &str) -> std::path::PathBuf {
    let nonce = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .unwrap()
      .as_nanos();
    let dir = std::env::temp_dir().join(format!("eagle-crypto-{prefix}-{}-{nonce}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    dir
  }

  #[test]
  fn base64_roundtrip() {
    let data: Vec<u8> = (0..=255u8).collect();
    let encoded = STANDARD.encode(&data);
    assert_eq!(STANDARD.decode(encoded.as_bytes()).unwrap(), data);
  }

  #[test]
  fn write_bytes_atomic_overwrites_existing_file() {
    let dir = temp_dir("write");
    let target = dir.join("payload.bin");

    write_bytes_atomic(&target, b"first").unwrap();
    assert_eq!(fs::read(&target).unwrap(), b"first");

    write_bytes_atomic(&target, b"second").unwrap();
    assert_eq!(fs::read(&target).unwrap(), b"second");

    // 临时文件必须被清理，目录里只保留目标文件。
    let entries: Vec<_> = fs::read_dir(&dir).unwrap().collect();
    assert_eq!(entries.len(), 1);

    fs::remove_dir_all(&dir).unwrap();
  }

  #[test]
  fn write_bytes_atomic_rejects_missing_directory() {
    let dir = temp_dir("missing").join("not-created");
    let target = dir.join("payload.bin");
    assert!(write_bytes_atomic(&target, b"data").is_err());
  }
}
