// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod crypto;
mod menu;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use crypto::ecdh::{ecdh_compute_shared_secret, ecdh_generate_keypair};
use crypto::signature::{signature_generate_keypair, signature_sign, signature_verify};
use std::fs::{self, File};
use std::io::Write;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Emitter;

fn main() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_process::init())
    .menu(menu::build)
    .on_menu_event(menu::handle_event)
    .invoke_handler(tauri::generate_handler![
      read_file_base64,
      write_file_base64,
      crypto_encrypt_text,
      crypto_decrypt_text,
      crypto_encrypt_bytes,
      crypto_decrypt_bytes,
      crypto_encrypt_file,
      crypto_decrypt_file,
      crypto_generate_keypair,
      ecdh_generate_keypair,
      ecdh_compute_shared_secret,
      signature_generate_keypair,
      signature_sign,
      signature_verify
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}

/// 读取文件并以标准 Base64 返回。
///
/// 通用文件读取命令（用于图片等非加密场景，以及兼容旧的前端调用）。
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

pub(crate) fn write_bytes_atomic_with_progress<F>(
  path: &Path,
  bytes: &[u8],
  mut on_progress: F,
) -> std::io::Result<()>
where
  F: FnMut(u64, u64),
{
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
    let total = bytes.len() as u64;
    let mut written = 0u64;

    if bytes.is_empty() {
      on_progress(0, 0);
    } else {
      for chunk in bytes.chunks(1024 * 1024) {
        file.write_all(chunk)?;
        written += chunk.len() as u64;
        on_progress(written, total);
      }
    }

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

pub(crate) fn write_bytes_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
  write_bytes_atomic_with_progress(path, bytes, |_, _| {})
}

#[tauri::command]
fn crypto_encrypt_text(algorithm_id: String, plain: String, key: String) -> Result<String, String> {
  crypto::encrypt_text(&algorithm_id, &plain, &key)
}

#[tauri::command]
fn crypto_decrypt_text(algorithm_id: String, cipher: String, key: String) -> Result<String, String> {
  crypto::decrypt_text(&algorithm_id, &cipher, &key)
}

#[tauri::command]
fn crypto_encrypt_bytes(algorithm_id: String, data: String, key: String) -> Result<String, String> {
  let bytes = STANDARD
    .decode(data.as_bytes())
    .map_err(|_| "文件内容不是有效的 Base64".to_string())?;
  let encrypted = crypto::encrypt_bytes(&algorithm_id, &bytes, &key)?;
  Ok(STANDARD.encode(encrypted))
}

#[tauri::command]
fn crypto_decrypt_bytes(algorithm_id: String, data: String, key: String) -> Result<String, String> {
  let bytes = STANDARD
    .decode(data.as_bytes())
    .map_err(|_| "文件内容不是有效的 Base64".to_string())?;
  let decrypted = crypto::decrypt_bytes(&algorithm_id, &bytes, &key)?;
  Ok(STANDARD.encode(decrypted))
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct FileProgressEvent {
  operation_id: String,
  stage: &'static str,
  progress: f64,
  processed: u64,
  total: u64,
}

#[tauri::command]
async fn crypto_encrypt_file(
  app: tauri::AppHandle,
  algorithm_id: String,
  key: String,
  input_path: String,
  output_path: String,
  operation_id: String,
) -> Result<(), String> {
  let app_handle = app.clone();

  match tauri::async_runtime::spawn_blocking(move || {
    crypto::encrypt_file_with_progress(
      &algorithm_id,
      &key,
      &input_path,
      &output_path,
      |progress| {
        let _ = app_handle.emit(
          "crypto-file-progress",
          FileProgressEvent {
            operation_id: operation_id.clone(),
            stage: progress.stage,
            progress: progress.progress,
            processed: progress.processed,
            total: progress.total,
          },
        );
      },
    )
  })
  .await
  {
    Ok(result) => result,
    Err(error) => Err(format!("文件处理任务失败：{error}")),
  }
}

#[tauri::command]
async fn crypto_decrypt_file(
  app: tauri::AppHandle,
  algorithm_id: String,
  key: String,
  input_path: String,
  output_path: String,
  operation_id: String,
) -> Result<(), String> {
  let app_handle = app.clone();

  match tauri::async_runtime::spawn_blocking(move || {
    crypto::decrypt_file_with_progress(
      &algorithm_id,
      &key,
      &input_path,
      &output_path,
      |progress| {
        let _ = app_handle.emit(
          "crypto-file-progress",
          FileProgressEvent {
            operation_id: operation_id.clone(),
            stage: progress.stage,
            progress: progress.progress,
            processed: progress.processed,
            total: progress.total,
          },
        );
      },
    )
  })
  .await
  {
    Ok(result) => result,
    Err(error) => Err(format!("文件处理任务失败：{error}")),
  }
}

#[tauri::command]
fn crypto_generate_keypair(algorithm_id: String) -> Result<crypto::CryptoKeyPair, String> {
  crypto::generate_keypair(&algorithm_id)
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
