//! 与前端 `app/lib/crypto` 保持相同格式的 Rust 密码学核心。
//! 桌面端通过 Tauri 命令直接调用这里的实现，避免把大文件完整转换成 JS 后再加密。

pub mod signature;
pub mod ecdh;

use aes::{Aes128, Aes256};
use aes_gcm::{Aes256Gcm, Nonce as GcmNonce};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use sha2::{Digest, Sha256, Sha512};
use std::fs;
use std::io::{BufReader, Read};
use std::path::Path;

const PBKDF2_ITERATIONS: u32 = 210_000;
const INSECURE_KDF_ITERATIONS: u32 = 10_000;
const ENVELOPE_MAGIC: &[u8] = b"EC2";
const LEGACY_CHUNK_SIZE: usize = 512;
const LEGACY_CIPHER_CHUNK_SIZE: usize = 528;
const FILE_READ_PROGRESS_END: f64 = 35.0;
const FILE_CRYPTO_PROGRESS_END: f64 = 70.0;

struct AlgorithmSpec {
  id: &'static str,
  name: &'static str,
  key_required: bool,
  text_mode: bool,
  file_mode: bool,
  raw_format: bool,
}

fn spec(algorithm_id: &str) -> Option<AlgorithmSpec> {
  let (name, key_required, text_mode, file_mode, raw_format) = match algorithm_id {
    "aes-256-gcm" => ("AES-256-GCM", true, true, true, false),
    "xchacha20-poly1305" => ("XChaCha20-Poly1305", true, true, true, false),
    "aes-256-cbc-hmac" => ("AES-256-CBC + HMAC-SHA256", true, true, true, false),
    "sm4-cbc-hmac" => ("SM4-CBC + HMAC-SHA256（国密）", true, true, true, false),
    "rsa-oaep-sha256" => ("RSA-OAEP（SHA-256）", true, true, true, false),
    "sm2" => ("SM2（国密）", true, true, true, false),
    "ecdh-p256" => ("ECDH P-256（混合加密）", true, true, true, false),
    "ecdh-p384" => ("ECDH P-384（混合加密）", true, true, true, false),
    "ecdh-secp256k1" => ("ECDH secp256k1（混合加密）", true, true, true, false),
    "aes-256-cbc" => ("AES-256-CBC（无认证）", true, true, true, false),
    "aes-128-ecb" => ("AES-128-ECB", true, true, true, false),
    "des-cbc" => ("DES-CBC", true, true, true, false),
    "3des-cbc" => ("3DES-CBC", true, true, true, false),
    "rc4" => ("RC4", true, true, true, false),
    "xor" => ("XOR 重复密钥异或", true, true, true, false),
    "vigenere" => ("维吉尼亚密码", true, true, false, false),
    "caesar" => ("凯撒密码", true, true, false, false),
    "rot13" => ("ROT13", false, true, false, false),
    "atbash" => ("埃特巴什（Atbash）", false, true, false, false),
    "base64" => ("Base64 编码", false, true, true, false),
    "hex" => ("Hex 十六进制编码", false, true, true, false),
    "aes-cbc-legacy" => ("AES-256-CBC（旧版 v0.3 兼容）", true, false, true, true),
    _ => return None,
  };

  Some(AlgorithmSpec {
    id: match algorithm_id {
      "aes-256-gcm" => "aes-256-gcm",
      "xchacha20-poly1305" => "xchacha20-poly1305",
      "aes-256-cbc-hmac" => "aes-256-cbc-hmac",
      "sm4-cbc-hmac" => "sm4-cbc-hmac",
      "rsa-oaep-sha256" => "rsa-oaep-sha256",
      "sm2" => "sm2",
      "ecdh-p256" => "ecdh-p256",
      "ecdh-p384" => "ecdh-p384",
      "ecdh-secp256k1" => "ecdh-secp256k1",
      "aes-256-cbc" => "aes-256-cbc",
      "aes-128-ecb" => "aes-128-ecb",
      "des-cbc" => "des-cbc",
      "3des-cbc" => "3des-cbc",
      "rc4" => "rc4",
      "xor" => "xor",
      "vigenere" => "vigenere",
      "caesar" => "caesar",
      "rot13" => "rot13",
      "atbash" => "atbash",
      "base64" => "base64",
      "hex" => "hex",
      "aes-cbc-legacy" => "aes-cbc-legacy",
      _ => unreachable!(),
    },
    name,
    key_required,
    text_mode,
    file_mode,
    raw_format,
  })
}

fn algorithm_name(algorithm_id: &str) -> String {
  spec(algorithm_id)
    .map(|item| item.name.to_string())
    .unwrap_or_else(|| algorithm_id.to_string())
}

fn base64_encode(data: &[u8]) -> String {
  STANDARD.encode(data)
}

fn base64_decode(data: &str) -> Result<Vec<u8>, String> {
  STANDARD
    .decode(data.as_bytes())
    .map_err(|_| "不是有效的 Base64 文本".to_string())
}

/// 接受 Base64 DER 或 PEM 文本，返回 DER 字节。
pub(crate) fn decode_der_or_pem(input: &str) -> Result<Vec<u8>, String> {
  let trimmed = input.trim();

  if trimmed.contains("-----BEGIN") {
    let body: String = trimmed
      .lines()
      .filter(|line| !line.trim_start().starts_with("-----"))
      .collect();
    return base64_decode(body.trim());
  }

  let body: String = trimmed.chars().filter(|character| !character.is_whitespace()).collect();
  base64_decode(&body)
}

fn random_bytes(length: usize) -> Result<Vec<u8>, String> {
  let mut buffer = vec![0u8; length];
  getrandom::fill(&mut buffer).map_err(|error| format!("无法生成安全随机数：{error}"))?;
  Ok(buffer)
}

fn derive_key(password: &str, salt: &[u8], length: usize, iterations: u32) -> Vec<u8> {
  let mut output = vec![0u8; length];
  pbkdf2::pbkdf2_hmac::<Sha512>(password.as_bytes(), salt, iterations, &mut output);
  output
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> Result<Vec<u8>, String> {
  use hmac::{Hmac, KeyInit, Mac};

  let mut mac = Hmac::<Sha256>::new_from_slice(key)
    .map_err(|_| "无效的 HMAC 密钥".to_string())?;
  mac.update(data);
  Ok(mac.finalize().into_bytes().to_vec())
}

fn hmac_verify(key: &[u8], data: &[u8], tag: &[u8]) -> Result<bool, String> {
  use hmac::{Hmac, KeyInit, Mac};

  let mut mac = Hmac::<Sha256>::new_from_slice(key)
    .map_err(|_| "无效的 HMAC 密钥".to_string())?;
  mac.update(data);
  Ok(mac.verify_slice(tag).is_ok())
}

fn pkcs7_pad(data: &[u8], block_size: usize) -> Vec<u8> {
  let padding = block_size - data.len() % block_size;
  let mut output = Vec::with_capacity(data.len() + padding);
  output.extend_from_slice(data);
  output.extend(std::iter::repeat_n(padding as u8, padding));
  output
}

fn pkcs7_unpad(data: &[u8], block_size: usize) -> Result<Vec<u8>, String> {
  let error = "解密失败：密码错误或密文已损坏".to_string();

  if data.is_empty() || data.len() % block_size != 0 {
    return Err(error);
  }

  let padding = *data.last().expect("non-empty") as usize;

  if padding == 0 || padding > block_size {
    return Err(error);
  }

  if !data[data.len() - padding..]
    .iter()
    .all(|byte| *byte as usize == padding)
  {
    return Err(error);
  }

  Ok(data[..data.len() - padding].to_vec())
}

fn aes_cbc_encrypt(key: &[u8], iv: &[u8], plain: &[u8]) -> Result<Vec<u8>, String> {
  use aes::cipher::{Block, BlockCipherEncrypt, KeyInit};

  let cipher = Aes256::new_from_slice(key).map_err(|_| "无效的 AES 密钥".to_string())?;
  let padded = pkcs7_pad(plain, 16);
  let mut output = Vec::with_capacity(padded.len());
  let mut previous = [0u8; 16];
  previous.copy_from_slice(&iv[..16]);

  for chunk in padded.chunks(16) {
    let mut block = Block::<Aes256>::default();
    for index in 0..16 {
      block[index] = chunk[index] ^ previous[index];
    }
    cipher.encrypt_block(&mut block);
    output.extend_from_slice(&block);
    previous.copy_from_slice(&block);
  }

  Ok(output)
}

fn aes_cbc_decrypt(key: &[u8], iv: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>, String> {
  use aes::cipher::{Block, BlockCipherDecrypt, KeyInit};

  let error = "解密失败：密码错误或密文已损坏".to_string();

  if ciphertext.is_empty() || ciphertext.len() % 16 != 0 {
    return Err(error);
  }

  let cipher = Aes256::new_from_slice(key).map_err(|_| "无效的 AES 密钥".to_string())?;
  let mut output = Vec::with_capacity(ciphertext.len());
  let mut previous = [0u8; 16];
  previous.copy_from_slice(&iv[..16]);

  for chunk in ciphertext.chunks(16) {
    let mut block = Block::<Aes256>::default();
    block.copy_from_slice(chunk);
    cipher.decrypt_block(&mut block);

    for index in 0..16 {
      output.push(block[index] ^ previous[index]);
    }

    previous.copy_from_slice(chunk);
  }

  pkcs7_unpad(&output, 16)
}

fn aes_ecb_encrypt(key: &[u8], plain: &[u8]) -> Result<Vec<u8>, String> {
  use aes::cipher::{Block, BlockCipherEncrypt, KeyInit};

  let cipher = Aes128::new_from_slice(key).map_err(|_| "无效的 AES 密钥".to_string())?;
  let padded = pkcs7_pad(plain, 16);
  let mut output = Vec::with_capacity(padded.len());

  for chunk in padded.chunks(16) {
    let mut block = Block::<Aes128>::default();
    block.copy_from_slice(chunk);
    cipher.encrypt_block(&mut block);
    output.extend_from_slice(&block);
  }

  Ok(output)
}

fn aes_ecb_decrypt(key: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>, String> {
  use aes::cipher::{Block, BlockCipherDecrypt, KeyInit};

  let error = "解密失败：密码错误或密文已损坏".to_string();

  if ciphertext.is_empty() || ciphertext.len() % 16 != 0 {
    return Err(error);
  }

  let cipher = Aes128::new_from_slice(key).map_err(|_| "无效的 AES 密钥".to_string())?;
  let mut output = Vec::with_capacity(ciphertext.len());

  for chunk in ciphertext.chunks(16) {
    let mut block = Block::<Aes128>::default();
    block.copy_from_slice(chunk);
    cipher.decrypt_block(&mut block);
    output.extend_from_slice(&block);
  }

  pkcs7_unpad(&output, 16)
}

fn des_cbc_encrypt(key: &[u8], iv: &[u8], plain: &[u8], triple: bool) -> Result<Vec<u8>, String> {
  use des::cipher::{Block, BlockCipherEncrypt, KeyInit};

  let padded = pkcs7_pad(plain, 8);
  let mut output = Vec::with_capacity(padded.len());
  let mut previous = [0u8; 8];
  previous.copy_from_slice(&iv[..8]);

  if triple {
    let cipher = des::TdesEde3::new_from_slice(key).map_err(|_| "无效的 3DES 密钥".to_string())?;

    for chunk in padded.chunks(8) {
      let mut block = Block::<des::TdesEde3>::default();
      for index in 0..8 {
        block[index] = chunk[index] ^ previous[index];
      }
      cipher.encrypt_block(&mut block);
      output.extend_from_slice(&block);
      previous.copy_from_slice(&block);
    }
  } else {
    let cipher = des::Des::new_from_slice(key).map_err(|_| "无效的 DES 密钥".to_string())?;

    for chunk in padded.chunks(8) {
      let mut block = Block::<des::Des>::default();
      for index in 0..8 {
        block[index] = chunk[index] ^ previous[index];
      }
      cipher.encrypt_block(&mut block);
      output.extend_from_slice(&block);
      previous.copy_from_slice(&block);
    }
  }

  Ok(output)
}

fn des_cbc_decrypt(key: &[u8], iv: &[u8], ciphertext: &[u8], triple: bool) -> Result<Vec<u8>, String> {
  use des::cipher::{Block, BlockCipherDecrypt, KeyInit};

  let error = "解密失败：密码错误或密文已损坏".to_string();

  if ciphertext.is_empty() || ciphertext.len() % 8 != 0 {
    return Err(error);
  }

  let mut output = Vec::with_capacity(ciphertext.len());
  let mut previous = [0u8; 8];
  previous.copy_from_slice(&iv[..8]);

  if triple {
    let cipher = des::TdesEde3::new_from_slice(key).map_err(|_| "无效的 3DES 密钥".to_string())?;

    for chunk in ciphertext.chunks(8) {
      let mut block = Block::<des::TdesEde3>::default();
      block.copy_from_slice(chunk);
      cipher.decrypt_block(&mut block);
      for index in 0..8 {
        output.push(block[index] ^ previous[index]);
      }
      previous.copy_from_slice(chunk);
    }
  } else {
    let cipher = des::Des::new_from_slice(key).map_err(|_| "无效的 DES 密钥".to_string())?;

    for chunk in ciphertext.chunks(8) {
      let mut block = Block::<des::Des>::default();
      block.copy_from_slice(chunk);
      cipher.decrypt_block(&mut block);
      for index in 0..8 {
        output.push(block[index] ^ previous[index]);
      }
      previous.copy_from_slice(chunk);
    }
  }

  pkcs7_unpad(&output, 8)
}

fn rc4_transform(key: &[u8], data: &[u8]) -> Result<Vec<u8>, String> {
  if key.is_empty() {
    return Err("RC4 密钥不能为空".to_string());
  }

  let mut state = [0u8; 256];
  for index in 0..256 {
    state[index] = index as u8;
  }

  let mut j = 0usize;
  for index in 0..256 {
    j = (j + state[index] as usize + key[index % key.len()] as usize) & 0xff;
    state.swap(index, j);
  }

  let mut i = 0usize;
  j = 0;
  let mut output = Vec::with_capacity(data.len());

  for byte in data {
    i = (i + 1) & 0xff;
    j = (j + state[i] as usize) & 0xff;
    state.swap(i, j);
    let key_byte = state[(state[i] as usize + state[j] as usize) & 0xff];
    output.push(byte ^ key_byte);
  }

  Ok(output)
}

fn xor_transform(key: &str, data: &[u8]) -> Vec<u8> {
  let key_stream = Sha256::digest(key.as_bytes());
  data
    .iter()
    .enumerate()
    .map(|(index, byte)| byte ^ key_stream[index % key_stream.len()])
    .collect()
}

fn hex_encode(data: &[u8]) -> String {
  let mut output = String::with_capacity(data.len() * 2);
  for byte in data {
    output.push_str(&format!("{byte:02x}"));
  }
  output
}

fn hex_decode(data: &str) -> Result<Vec<u8>, String> {
  let clean: String = data.chars().filter(|character| !character.is_whitespace()).collect();

  if clean.len() % 2 != 0 || !clean.chars().all(|character| character.is_ascii_hexdigit()) {
    return Err("不是有效的十六进制文本".to_string());
  }

  let mut output = Vec::with_capacity(clean.len() / 2);
  let bytes = clean.as_bytes();

  for index in (0..bytes.len()).step_by(2) {
    let pair = std::str::from_utf8(&bytes[index..index + 2]).map_err(|_| "不是有效的十六进制文本".to_string())?;
    let value = u8::from_str_radix(pair, 16).map_err(|_| "不是有效的十六进制文本".to_string())?;
    output.push(value);
  }

  Ok(output)
}

fn parse_caesar_shift(key: &str) -> Result<i32, String> {
  let trimmed = key.trim();

  if trimmed.is_empty() || !trimmed.chars().all(|character| character.is_ascii_digit()) {
    return Err("位移量必须是 1-25 之间的整数".to_string());
  }

  let shift: i32 = trimmed
    .parse()
    .map_err(|_| "位移量必须是 1-25 之间的整数".to_string())?;

  if !(1..=25).contains(&shift) {
    return Err("位移量必须是 1-25 之间的整数".to_string());
  }

  Ok(shift)
}

fn shift_ascii_letter(character: char, shift: i32) -> char {
  let code = character as i32;

  if (65..=90).contains(&code) {
    char::from_u32((((code - 65 + shift).rem_euclid(26)) + 65) as u32).unwrap()
  } else if (97..=122).contains(&code) {
    char::from_u32((((code - 97 + shift).rem_euclid(26)) + 97) as u32).unwrap()
  } else {
    character
  }
}

fn caesar_transform(text: &str, shift: i32) -> String {
  text.chars().map(|character| shift_ascii_letter(character, shift)).collect()
}

fn atbash_transform(text: &str) -> String {
  text
    .chars()
    .map(|character| {
      let code = character as u32;
      if (65..=90).contains(&code) {
        char::from_u32(90 - (code - 65)).unwrap()
      } else if (97..=122).contains(&code) {
        char::from_u32(122 - (code - 97)).unwrap()
      } else {
        character
      }
    })
    .collect()
}

fn parse_vigenere_key(key: &str) -> Result<Vec<i32>, String> {
  let shifts: Vec<i32> = key
    .trim()
    .chars()
    .filter(|character| character.is_ascii_alphabetic())
    .map(|character| character.to_ascii_uppercase() as i32 - 65)
    .collect();

  if shifts.is_empty() {
    return Err("维吉尼亚密钥至少需要包含一个英文字母".to_string());
  }

  Ok(shifts)
}

fn vigenere_transform(text: &str, shifts: &[i32], direction: i32) -> String {
  let mut key_index = 0usize;

  text
    .chars()
    .map(|character| {
      let code = character as i32;
      let (base, is_letter) = if (65..=90).contains(&code) {
        (65, true)
      } else if (97..=122).contains(&code) {
        (97, true)
      } else {
        (0, false)
      };

      if !is_letter {
        return character;
      }

      let shift = shifts[key_index % shifts.len()] * direction;
      key_index += 1;
      char::from_u32((((code - base + shift).rem_euclid(26)) + base) as u32).unwrap()
    })
    .collect()
}

fn encode_envelope(algorithm_id: &str, payload: &[u8]) -> Vec<u8> {
  let id_bytes = algorithm_id.as_bytes();
  let mut output = Vec::with_capacity(4 + id_bytes.len() + payload.len());
  output.extend_from_slice(ENVELOPE_MAGIC);
  output.push(id_bytes.len() as u8);
  output.extend_from_slice(id_bytes);
  output.extend_from_slice(payload);
  output
}

fn decode_envelope(data: &[u8]) -> Option<(&str, &[u8])> {
  if data.len() < 4 || &data[..3] != ENVELOPE_MAGIC {
    return None;
  }

  let id_length = data[3] as usize;

  if data.len() < 4 + id_length {
    return None;
  }

  let algorithm_id = std::str::from_utf8(&data[4..4 + id_length]).ok()?;
  Some((algorithm_id, &data[4 + id_length..]))
}

fn algorithm_mismatch(actual_algorithm_id: &str) -> String {
  format!(
    "密文使用的算法是「{}」，请在算法列表中选择对应算法",
    algorithm_name(actual_algorithm_id)
  )
}

fn validate_key(spec: &AlgorithmSpec, key: &str) -> Result<(), String> {
  if spec.key_required && key.is_empty() {
    return Err(format!("算法 {} 需要输入密钥", spec.name));
  }
  Ok(())
}

fn aes_gcm_encrypt_payload(plain: &[u8], key: &str) -> Result<Vec<u8>, String> {
  use aes_gcm::aead::{Aead, KeyInit};

  let salt = random_bytes(16)?;
  let nonce = random_bytes(12)?;
  let derived = derive_key(key, &salt, 32, PBKDF2_ITERATIONS);
  let cipher = Aes256Gcm::new_from_slice(&derived).map_err(|_| "无效的 AES 密钥".to_string())?;
  let nonce_value = GcmNonce::try_from(&nonce[..]).map_err(|_| "无效的 AES-GCM nonce".to_string())?;
  let ciphertext = cipher
    .encrypt(&nonce_value, plain)
    .map_err(|_| "加密失败".to_string())?;

  let mut output = salt;
  output.extend_from_slice(&nonce);
  output.extend_from_slice(&ciphertext);
  Ok(output)
}

fn aes_gcm_decrypt_payload(ciphertext: &[u8], key: &str) -> Result<Vec<u8>, String> {
  use aes_gcm::aead::{Aead, KeyInit};

  if ciphertext.len() < 16 + 12 + 16 {
    return Err("密文长度不足或已损坏".to_string());
  }

  let salt = &ciphertext[..16];
  let nonce = &ciphertext[16..28];
  let data = &ciphertext[28..];
  let derived = derive_key(key, salt, 32, PBKDF2_ITERATIONS);
  let cipher = Aes256Gcm::new_from_slice(&derived).map_err(|_| "无效的 AES 密钥".to_string())?;
  let nonce_value = GcmNonce::try_from(nonce).map_err(|_| "无效的 AES-GCM nonce".to_string())?;

  cipher
    .decrypt(&nonce_value, data)
    .map_err(|_| "解密失败：密码错误或密文已被篡改".to_string())
}

fn xchacha_encrypt_payload(plain: &[u8], key: &str) -> Result<Vec<u8>, String> {
  use chacha20poly1305::aead::{Aead, KeyInit};

  let salt = random_bytes(16)?;
  let nonce = random_bytes(24)?;
  let derived = derive_key(key, &salt, 32, PBKDF2_ITERATIONS);
  let cipher = XChaCha20Poly1305::new_from_slice(&derived)
    .map_err(|_| "无效的 ChaCha20 密钥".to_string())?;
  let nonce_value = XNonce::try_from(&nonce[..]).map_err(|_| "无效的 XChaCha20 nonce".to_string())?;
  let ciphertext = cipher
    .encrypt(&nonce_value, plain)
    .map_err(|_| "加密失败".to_string())?;

  let mut output = salt;
  output.extend_from_slice(&nonce);
  output.extend_from_slice(&ciphertext);
  Ok(output)
}

fn xchacha_decrypt_payload(ciphertext: &[u8], key: &str) -> Result<Vec<u8>, String> {
  use chacha20poly1305::aead::{Aead, KeyInit};

  if ciphertext.len() < 16 + 24 + 16 {
    return Err("密文长度不足或已损坏".to_string());
  }

  let salt = &ciphertext[..16];
  let nonce = &ciphertext[16..40];
  let data = &ciphertext[40..];
  let derived = derive_key(key, salt, 32, PBKDF2_ITERATIONS);
  let cipher = XChaCha20Poly1305::new_from_slice(&derived)
    .map_err(|_| "无效的 ChaCha20 密钥".to_string())?;
  let nonce_value = XNonce::try_from(nonce).map_err(|_| "无效的 XChaCha20 nonce".to_string())?;

  cipher
    .decrypt(&nonce_value, data)
    .map_err(|_| "解密失败：密码错误或密文已被篡改".to_string())
}

fn cbc_hmac_encrypt_payload(plain: &[u8], key: &str) -> Result<Vec<u8>, String> {
  let salt = random_bytes(16)?;
  let iv = random_bytes(16)?;
  let derived = derive_key(key, &salt, 64, PBKDF2_ITERATIONS);
  let ciphertext = aes_cbc_encrypt(&derived[..32], &iv, plain)?;

  let mut body = salt;
  body.extend_from_slice(&iv);
  body.extend_from_slice(&ciphertext);
  let mac = hmac_sha256(&derived[32..], &body)?;
  body.extend_from_slice(&mac);
  Ok(body)
}

fn cbc_hmac_decrypt_payload(ciphertext: &[u8], key: &str) -> Result<Vec<u8>, String> {
  if ciphertext.len() < 16 + 16 + 16 + 32 {
    return Err("密文长度不足或已损坏".to_string());
  }

  let mac_start = ciphertext.len() - 32;
  let body = &ciphertext[..mac_start];
  let mac = &ciphertext[mac_start..];
  let salt = &body[..16];
  let iv = &body[16..32];
  let data = &body[32..];
  let derived = derive_key(key, salt, 64, PBKDF2_ITERATIONS);

  if !hmac_verify(&derived[32..], body, mac)? {
    return Err("解密失败：密码错误或密文已被篡改".to_string());
  }

  aes_cbc_decrypt(&derived[..32], iv, data)
}

fn sm4_cbc_encrypt(key: &[u8], iv: &[u8], plain: &[u8]) -> Result<Vec<u8>, String> {
  use sm4::cipher::{Block, BlockCipherEncrypt, KeyInit};

  let cipher = sm4::Sm4::new_from_slice(key).map_err(|_| "无效的 SM4 密钥".to_string())?;
  let padded = pkcs7_pad(plain, 16);
  let mut output = Vec::with_capacity(padded.len());
  let mut previous = [0u8; 16];
  previous.copy_from_slice(&iv[..16]);

  for chunk in padded.chunks(16) {
    let mut block = Block::<sm4::Sm4>::default();
    for index in 0..16 {
      block[index] = chunk[index] ^ previous[index];
    }
    cipher.encrypt_block(&mut block);
    output.extend_from_slice(&block);
    previous.copy_from_slice(&block);
  }

  Ok(output)
}

fn sm4_cbc_decrypt(key: &[u8], iv: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>, String> {
  use sm4::cipher::{Block, BlockCipherDecrypt, KeyInit};

  let error = "解密失败：密码错误或密文已损坏".to_string();

  if ciphertext.is_empty() || ciphertext.len() % 16 != 0 {
    return Err(error);
  }

  let cipher = sm4::Sm4::new_from_slice(key).map_err(|_| "无效的 SM4 密钥".to_string())?;
  let mut output = Vec::with_capacity(ciphertext.len());
  let mut previous = [0u8; 16];
  previous.copy_from_slice(&iv[..16]);

  for chunk in ciphertext.chunks(16) {
    let mut block = Block::<sm4::Sm4>::default();
    block.copy_from_slice(chunk);
    cipher.decrypt_block(&mut block);
    for index in 0..16 {
      output.push(block[index] ^ previous[index]);
    }
    previous.copy_from_slice(chunk);
  }

  pkcs7_unpad(&output, 16)
}

fn sm4_cbc_hmac_encrypt_payload(plain: &[u8], key: &str) -> Result<Vec<u8>, String> {
  let salt = random_bytes(16)?;
  let iv = random_bytes(16)?;
  let derived = derive_key(key, &salt, 48, PBKDF2_ITERATIONS);
  let ciphertext = sm4_cbc_encrypt(&derived[..16], &iv, plain)?;

  let mut body = salt;
  body.extend_from_slice(&iv);
  body.extend_from_slice(&ciphertext);
  let mac = hmac_sha256(&derived[16..], &body)?;
  body.extend_from_slice(&mac);
  Ok(body)
}

fn sm4_cbc_hmac_decrypt_payload(ciphertext: &[u8], key: &str) -> Result<Vec<u8>, String> {
  if ciphertext.len() < 16 + 16 + 16 + 32 {
    return Err("密文长度不足或已损坏".to_string());
  }

  let mac_start = ciphertext.len() - 32;
  let body = &ciphertext[..mac_start];
  let mac = &ciphertext[mac_start..];
  let salt = &body[..16];
  let iv = &body[16..32];
  let data = &body[32..];
  let derived = derive_key(key, salt, 48, PBKDF2_ITERATIONS);

  if !hmac_verify(&derived[16..], body, mac)? {
    return Err("解密失败：密码错误或密文已被篡改".to_string());
  }

  sm4_cbc_decrypt(&derived[..16], iv, data)
}

fn rsa_oaep_encrypt_payload(plain: &[u8], public_key_base64: &str) -> Result<Vec<u8>, String> {
  use aes_gcm::aead::{Aead, KeyInit};
  use rsa::pkcs8::DecodePublicKey;

  let der = decode_der_or_pem(public_key_base64)?;
  let public_key = rsa::PublicKey::from_public_key_der(&der)
    .map_err(|_| "无效的 RSA 公钥或证书公钥".to_string())?;
  let aes_key = random_bytes(32)?;
  let nonce = random_bytes(12)?;
  let cipher = Aes256Gcm::new_from_slice(&aes_key).map_err(|_| "无法初始化 AES-GCM".to_string())?;
  let nonce_value = GcmNonce::try_from(&nonce[..]).map_err(|_| "无效的 AES-GCM nonce".to_string())?;
  let ciphertext = cipher
    .encrypt(&nonce_value, plain)
    .map_err(|_| "加密失败".to_string())?;
  let encrypted_key = public_key
    .oaep_encrypt::<Sha256>(&aes_key)
    .map_err(|_| "RSA-OAEP 加密失败".to_string())?;

  let mut output = Vec::with_capacity(2 + encrypted_key.len() + nonce.len() + ciphertext.len());
  output.extend_from_slice(&(encrypted_key.len() as u16).to_be_bytes());
  output.extend_from_slice(&encrypted_key);
  output.extend_from_slice(&nonce);
  output.extend_from_slice(&ciphertext);
  Ok(output)
}

fn rsa_oaep_decrypt_payload(ciphertext: &[u8], private_key_base64: &str) -> Result<Vec<u8>, String> {
  use aes_gcm::aead::{Aead, KeyInit};
  use rsa::pkcs8::DecodePrivateKey;

  let der = decode_der_or_pem(private_key_base64)?;
  let private_key = rsa::PrivateKey::from_pkcs8_der(&der)
    .map_err(|_| "无效的 RSA 私钥".to_string())?;

  if ciphertext.len() < 2 + 12 + 16 {
    return Err("密文长度不足或已损坏".to_string());
  }

  let encrypted_key_length = u16::from_be_bytes([ciphertext[0], ciphertext[1]]) as usize;
  let header_length = 2 + encrypted_key_length;

  if encrypted_key_length == 0 || ciphertext.len() < header_length + 12 + 16 {
    return Err("密文长度不足或已损坏".to_string());
  }

  let encrypted_key = &ciphertext[2..header_length];
  let nonce = &ciphertext[header_length..header_length + 12];
  let data = &ciphertext[header_length + 12..];
  let aes_key = private_key
    .oaep_decrypt::<Sha256>(encrypted_key)
    .map_err(|_| "解密失败：私钥错误或密文已被篡改".to_string())?;
  let cipher = Aes256Gcm::new_from_slice(&aes_key).map_err(|_| "无法初始化 AES-GCM".to_string())?;
  let nonce_value = GcmNonce::try_from(nonce).map_err(|_| "无效的 AES-GCM nonce".to_string())?;

  cipher
    .decrypt(&nonce_value, data)
    .map_err(|_| "解密失败：私钥错误或密文已被篡改".to_string())
}

fn sm2_encrypt_payload(plain: &[u8], public_key_hex: &str) -> Result<Vec<u8>, String> {
  use aes_gcm::aead::{Aead, KeyInit};
  use sm2::pke::EncryptingKey;

  let bytes = hex_decode(public_key_hex)?;
  let public_key =
    sm2::PublicKey::from_sec1_bytes(&bytes).map_err(|_| "无效的 SM2 公钥".to_string())?;
  let encrypting_key = EncryptingKey::new(public_key);
  let mut rng = getrandom::SysRng;
  let aes_key = random_bytes(32)?;
  let nonce = random_bytes(12)?;
  let cipher = Aes256Gcm::new_from_slice(&aes_key)
    .map_err(|_| "无法初始化 AES-GCM".to_string())?;
  let nonce_value = GcmNonce::try_from(&nonce[..])
    .map_err(|_| "无效的 AES-GCM nonce".to_string())?;
  let ciphertext = cipher
    .encrypt(&nonce_value, plain)
    .map_err(|_| "加密失败".to_string())?;
  let wrapped_key = encrypting_key
    .encrypt(&mut rng, &aes_key)
    .map_err(|_| "SM2 加密失败".to_string())?;

  let mut output = Vec::new();
  output.extend_from_slice(&(wrapped_key.len() as u16).to_be_bytes());
  output.extend_from_slice(&wrapped_key);
  output.extend_from_slice(&nonce);
  output.extend_from_slice(&ciphertext);
  Ok(output)
}

fn sm2_decrypt_payload(ciphertext: &[u8], private_key_hex: &str) -> Result<Vec<u8>, String> {
  use aes_gcm::aead::{Aead, KeyInit};

  if ciphertext.len() < 2 + 12 + 16 {
    return Err("密文长度不足或已损坏".to_string());
  }

  let wrapped_key_length = u16::from_be_bytes([ciphertext[0], ciphertext[1]]) as usize;
  let header_length = 2 + wrapped_key_length;

  if wrapped_key_length == 0 || ciphertext.len() < header_length + 12 + 16 {
    return Err("密文长度不足或已损坏".to_string());
  }

  let wrapped_key = &ciphertext[2..header_length];
  let nonce = &ciphertext[header_length..header_length + 12];
  let data = &ciphertext[header_length + 12..];
  let bytes = hex_decode(private_key_hex)?;
  let secret_key =
    sm2::SecretKey::from_slice(&bytes).map_err(|_| "无效的 SM2 私钥".to_string())?;
  let decrypting_key = sm2::pke::DecryptingKey::new(secret_key);
  let aes_key = decrypting_key
    .decrypt(wrapped_key)
    .map_err(|_| "解密失败：私钥错误或密文已被篡改".to_string())?;
  let cipher = Aes256Gcm::new_from_slice(&aes_key)
    .map_err(|_| "无法初始化 AES-GCM".to_string())?;
  let nonce_value = GcmNonce::try_from(nonce)
    .map_err(|_| "无效的 AES-GCM nonce".to_string())?;

  cipher
    .decrypt(&nonce_value, data)
    .map_err(|_| "解密失败：私钥错误或密文已被篡改".to_string())
}

pub(crate) fn pem_encode(label: &str, der: &[u8]) -> String {
  let encoded = base64_encode(der);
  let mut output = format!("-----BEGIN {label}-----\n");

  for chunk in encoded.as_bytes().chunks(64) {
    output.push_str(std::str::from_utf8(chunk).unwrap_or_default());
    output.push('\n');
  }

  output.push_str(&format!("-----END {label}-----\n"));
  output
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CryptoKeyPair {
  pub public_key: String,
  pub private_key: String,
}

pub fn generate_keypair(algorithm_id: &str) -> Result<CryptoKeyPair, String> {
  use sm2::elliptic_curve::sec1::ToSec1Point;

  match algorithm_id {
    "rsa-oaep-sha256" => {
      use rsa::pkcs8::{EncodePrivateKey, EncodePublicKey};
      use rsa::{Generate, PrivateKey};

      let private_key = PrivateKey::generate();
      let private_der = private_key
        .to_pkcs8_der()
        .map_err(|error| format!("无法导出 RSA 私钥：{error}"))?;
      let public_der = private_key
        .to_public_key()
        .to_public_key_der()
        .map_err(|error| format!("无法导出 RSA 公钥：{error}"))?;

      Ok(CryptoKeyPair {
        public_key: pem_encode("PUBLIC KEY", public_der.as_bytes()),
        private_key: pem_encode("PRIVATE KEY", private_der.as_bytes()),
      })
    }
    "sm2" => loop {
      let bytes = random_bytes(32)?;

      if let Ok(secret_key) = sm2::SecretKey::from_slice(&bytes) {
        let public_key = secret_key.public_key();
        let public_bytes = public_key.to_sec1_point(false);

        return Ok(CryptoKeyPair {
          public_key: hex_encode(public_bytes.as_bytes()),
          private_key: hex_encode(secret_key.to_bytes().as_slice()),
        });
      }
    },
    "ecdh-p256" | "ecdh-p384" | "ecdh-secp256k1" => {
      let keypair = ecdh::generate_keypair(algorithm_id)?;
      Ok(CryptoKeyPair {
        public_key: keypair.public_key,
        private_key: keypair.private_key,
      })
    }
    _ => Err(format!("算法 {algorithm_id} 不支持生成密钥对")),
  }
}

fn aes_cbc_encrypt_payload(plain: &[u8], key: &str) -> Result<Vec<u8>, String> {
  let salt = random_bytes(16)?;
  let iv = random_bytes(16)?;
  let derived = derive_key(key, &salt, 32, PBKDF2_ITERATIONS);
  let ciphertext = aes_cbc_encrypt(&derived, &iv, plain)?;

  let mut output = salt;
  output.extend_from_slice(&iv);
  output.extend_from_slice(&ciphertext);
  Ok(output)
}

fn aes_cbc_decrypt_payload(ciphertext: &[u8], key: &str) -> Result<Vec<u8>, String> {
  if ciphertext.len() < 16 + 16 + 16 {
    return Err("密文长度不足或已损坏".to_string());
  }

  let salt = &ciphertext[..16];
  let iv = &ciphertext[16..32];
  let data = &ciphertext[32..];
  let derived = derive_key(key, salt, 32, PBKDF2_ITERATIONS);
  aes_cbc_decrypt(&derived, iv, data)
}

fn aes_ecb_encrypt_payload(plain: &[u8], key: &str) -> Result<Vec<u8>, String> {
  let salt = random_bytes(16)?;
  let derived = derive_key(key, &salt, 16, INSECURE_KDF_ITERATIONS);
  let ciphertext = aes_ecb_encrypt(&derived, plain)?;

  let mut output = salt;
  output.extend_from_slice(&ciphertext);
  Ok(output)
}

fn aes_ecb_decrypt_payload(ciphertext: &[u8], key: &str) -> Result<Vec<u8>, String> {
  if ciphertext.len() < 16 + 16 {
    return Err("密文长度不足或已损坏".to_string());
  }

  let salt = &ciphertext[..16];
  let data = &ciphertext[16..];
  let derived = derive_key(key, salt, 16, INSECURE_KDF_ITERATIONS);
  aes_ecb_decrypt(&derived, data)
}

fn des_cbc_encrypt_payload(plain: &[u8], key: &str, triple: bool) -> Result<Vec<u8>, String> {
  let salt = random_bytes(16)?;
  let iv = random_bytes(8)?;
  let key_length = if triple { 24 } else { 8 };
  let derived = derive_key(key, &salt, key_length, INSECURE_KDF_ITERATIONS);
  let ciphertext = des_cbc_encrypt(&derived, &iv, plain, triple)?;

  let mut output = salt;
  output.extend_from_slice(&iv);
  output.extend_from_slice(&ciphertext);
  Ok(output)
}

fn des_cbc_decrypt_payload(ciphertext: &[u8], key: &str, triple: bool) -> Result<Vec<u8>, String> {
  if ciphertext.len() < 16 + 8 + 8 {
    return Err("密文长度不足或已损坏".to_string());
  }

  let salt = &ciphertext[..16];
  let iv = &ciphertext[16..24];
  let data = &ciphertext[24..];
  let key_length = if triple { 24 } else { 8 };
  let derived = derive_key(key, salt, key_length, INSECURE_KDF_ITERATIONS);
  des_cbc_decrypt(&derived, iv, data, triple)
}

fn rc4_encrypt_payload(plain: &[u8], key: &str) -> Result<Vec<u8>, String> {
  let salt = random_bytes(16)?;
  let derived = derive_key(key, &salt, 16, INSECURE_KDF_ITERATIONS);
  let ciphertext = rc4_transform(&derived, plain)?;

  let mut output = salt;
  output.extend_from_slice(&ciphertext);
  Ok(output)
}

fn rc4_decrypt_payload(ciphertext: &[u8], key: &str) -> Result<Vec<u8>, String> {
  if ciphertext.len() < 16 {
    return Err("密文长度不足或已损坏".to_string());
  }

  let salt = &ciphertext[..16];
  let data = &ciphertext[16..];
  let derived = derive_key(key, salt, 16, INSECURE_KDF_ITERATIONS);
  rc4_transform(&derived, data)
}

fn legacy_key(password: &str) -> Vec<u8> {
  let mut key = vec![b'0'; 32];
  let bytes = password.as_bytes();
  let length = bytes.len().min(32);
  key[..length].copy_from_slice(&bytes[..length]);
  key
}

fn legacy_encrypt_payload(plain: &[u8], key: &str) -> Result<Vec<u8>, String> {
  if plain.is_empty() {
    return Ok(Vec::new());
  }

  let key_bytes = legacy_key(key);
  let iv = &key_bytes[..16];
  let mut output = Vec::new();

  for chunk in plain.chunks(LEGACY_CHUNK_SIZE) {
    output.extend_from_slice(&aes_cbc_encrypt(&key_bytes, iv, chunk)?);
  }

  Ok(output)
}

fn legacy_decrypt_payload(ciphertext: &[u8], key: &str) -> Result<Vec<u8>, String> {
  if ciphertext.is_empty() {
    return Ok(Vec::new());
  }

  if ciphertext.len() % 16 != 0 {
    return Err("不是旧版 v0.3 加密文件，或文件已损坏".to_string());
  }

  let key_bytes = legacy_key(key);
  let iv = &key_bytes[..16];
  let mut output = Vec::new();
  let mut offset = 0usize;

  while ciphertext.len() - offset > LEGACY_CIPHER_CHUNK_SIZE {
    output.extend_from_slice(&aes_cbc_decrypt(
      &key_bytes,
      iv,
      &ciphertext[offset..offset + LEGACY_CIPHER_CHUNK_SIZE],
    )?);
    offset += LEGACY_CIPHER_CHUNK_SIZE;
  }

  let last = &ciphertext[offset..];

  if last.is_empty() || last.len() % 16 != 0 {
    return Err("不是旧版 v0.3 加密文件，或文件已损坏".to_string());
  }

  output.extend_from_slice(&aes_cbc_decrypt(&key_bytes, iv, last)?);
  Ok(output)
}

fn encrypt_payload(algorithm_id: &str, plain: &[u8], key: &str) -> Result<Vec<u8>, String> {
  match algorithm_id {
    "aes-256-gcm" => aes_gcm_encrypt_payload(plain, key),
    "xchacha20-poly1305" => xchacha_encrypt_payload(plain, key),
    "aes-256-cbc-hmac" => cbc_hmac_encrypt_payload(plain, key),
    "sm4-cbc-hmac" => sm4_cbc_hmac_encrypt_payload(plain, key),
    "rsa-oaep-sha256" => rsa_oaep_encrypt_payload(plain, key),
    "sm2" => sm2_encrypt_payload(plain, key),
    "ecdh-p256" | "ecdh-p384" | "ecdh-secp256k1" => ecdh::encrypt_payload(algorithm_id, plain, key),
    "aes-256-cbc" => aes_cbc_encrypt_payload(plain, key),
    "aes-128-ecb" => aes_ecb_encrypt_payload(plain, key),
    "des-cbc" => des_cbc_encrypt_payload(plain, key, false),
    "3des-cbc" => des_cbc_encrypt_payload(plain, key, true),
    "rc4" => rc4_encrypt_payload(plain, key),
    "xor" => Ok(xor_transform(key, plain)),
    "base64" => Ok(base64_encode(plain).into_bytes()),
    "hex" => Ok(hex_encode(plain).into_bytes()),
    "aes-cbc-legacy" => legacy_encrypt_payload(plain, key),
    _ => Err(format!("算法 {} 不支持二进制加解密", algorithm_name(algorithm_id))),
  }
}

fn decrypt_payload(algorithm_id: &str, ciphertext: &[u8], key: &str) -> Result<Vec<u8>, String> {
  match algorithm_id {
    "aes-256-gcm" => aes_gcm_decrypt_payload(ciphertext, key),
    "xchacha20-poly1305" => xchacha_decrypt_payload(ciphertext, key),
    "aes-256-cbc-hmac" => cbc_hmac_decrypt_payload(ciphertext, key),
    "sm4-cbc-hmac" => sm4_cbc_hmac_decrypt_payload(ciphertext, key),
    "rsa-oaep-sha256" => rsa_oaep_decrypt_payload(ciphertext, key),
    "sm2" => sm2_decrypt_payload(ciphertext, key),
    "ecdh-p256" | "ecdh-p384" | "ecdh-secp256k1" => ecdh::decrypt_payload(algorithm_id, ciphertext, key),
    "aes-256-cbc" => aes_cbc_decrypt_payload(ciphertext, key),
    "aes-128-ecb" => aes_ecb_decrypt_payload(ciphertext, key),
    "des-cbc" => des_cbc_decrypt_payload(ciphertext, key, false),
    "3des-cbc" => des_cbc_decrypt_payload(ciphertext, key, true),
    "rc4" => rc4_decrypt_payload(ciphertext, key),
    "xor" => Ok(xor_transform(key, ciphertext)),
    "base64" => {
      let text = String::from_utf8(ciphertext.to_vec())
        .map_err(|_| "解密结果不是有效的 UTF-8 文本".to_string())?;
      base64_decode(&text)
    }
    "hex" => {
      let text = String::from_utf8(ciphertext.to_vec())
        .map_err(|_| "解密结果不是有效的 UTF-8 文本".to_string())?;
      hex_decode(&text)
    }
    "aes-cbc-legacy" => legacy_decrypt_payload(ciphertext, key),
    _ => Err(format!("算法 {} 不支持二进制加解密", algorithm_name(algorithm_id))),
  }
}

fn encrypt_direct_text(algorithm_id: &str, plain: &str, key: &str) -> Result<String, String> {
  match algorithm_id {
    "base64" => Ok(base64_encode(plain.as_bytes())),
    "hex" => Ok(hex_encode(plain.as_bytes())),
    "caesar" => Ok(caesar_transform(plain, parse_caesar_shift(key)?)),
    "rot13" => Ok(caesar_transform(plain, 13)),
    "atbash" => Ok(atbash_transform(plain)),
    "vigenere" => Ok(vigenere_transform(plain, &parse_vigenere_key(key)?, 1)),
    _ => Err("不支持的文本算法".to_string()),
  }
}

fn decrypt_direct_text(algorithm_id: &str, cipher: &str, key: &str) -> Result<String, String> {
  match algorithm_id {
    "base64" => {
      let bytes = base64_decode(&cipher.chars().filter(|character| !character.is_whitespace()).collect::<String>())?;
      String::from_utf8(bytes).map_err(|_| "解密结果不是有效的 UTF-8 文本".to_string())
    }
    "hex" => {
      let bytes = hex_decode(cipher)?;
      String::from_utf8(bytes).map_err(|_| "解密结果不是有效的 UTF-8 文本".to_string())
    }
    "caesar" => Ok(caesar_transform(cipher, 26 - parse_caesar_shift(key)?)),
    "rot13" => Ok(caesar_transform(cipher, 13)),
    "atbash" => Ok(atbash_transform(cipher)),
    "vigenere" => Ok(vigenere_transform(cipher, &parse_vigenere_key(key)?, -1)),
    _ => Err("不支持的文本算法".to_string()),
  }
}

fn is_direct_text_algorithm(algorithm_id: &str) -> bool {
  matches!(
    algorithm_id,
    "base64" | "hex" | "caesar" | "rot13" | "atbash" | "vigenere"
  )
}

pub fn encrypt_bytes(algorithm_id: &str, plain: &[u8], key: &str) -> Result<Vec<u8>, String> {
  let spec = spec(algorithm_id).ok_or_else(|| format!("未知的算法：{algorithm_id}"))?;

  if !spec.file_mode {
    return Err(format!("算法 {} 仅支持文本加解密", spec.name));
  }

  validate_key(&spec, key)?;
  let payload = encrypt_payload(spec.id, plain, key)?;

  if spec.raw_format {
    Ok(payload)
  } else {
    Ok(encode_envelope(spec.id, &payload))
  }
}

pub fn decrypt_bytes(algorithm_id: &str, ciphertext: &[u8], key: &str) -> Result<Vec<u8>, String> {
  let spec = spec(algorithm_id).ok_or_else(|| format!("未知的算法：{algorithm_id}"))?;

  if !spec.file_mode {
    return Err(format!("算法 {} 仅支持文本加解密", spec.name));
  }

  validate_key(&spec, key)?;

  if let Some((actual_id, payload)) = decode_envelope(ciphertext) {
    if actual_id != spec.id {
      return Err(algorithm_mismatch(actual_id));
    }
    return decrypt_payload(spec.id, payload, key);
  }

  if spec.raw_format {
    return decrypt_payload(spec.id, ciphertext, key);
  }

  Err("密文格式无效：不是本应用生成的密文，或文件已损坏".to_string())
}

pub fn encrypt_text(algorithm_id: &str, plain: &str, key: &str) -> Result<String, String> {
  let spec = spec(algorithm_id).ok_or_else(|| format!("未知的算法：{algorithm_id}"))?;

  if !spec.text_mode {
    return Err(format!("算法 {} 仅支持文件加解密", spec.name));
  }

  validate_key(&spec, key)?;

  if is_direct_text_algorithm(spec.id) {
    return encrypt_direct_text(spec.id, plain, key);
  }

  let payload = encrypt_payload(spec.id, plain.as_bytes(), key)?;
  Ok(base64_encode(&encode_envelope(spec.id, &payload)))
}

pub fn decrypt_text(algorithm_id: &str, cipher: &str, key: &str) -> Result<String, String> {
  let spec = spec(algorithm_id).ok_or_else(|| format!("未知的算法：{algorithm_id}"))?;

  if !spec.text_mode {
    return Err(format!("算法 {} 仅支持文件加解密", spec.name));
  }

  validate_key(&spec, key)?;

  if is_direct_text_algorithm(spec.id) {
    return decrypt_direct_text(spec.id, cipher, key);
  }

  let bytes = base64_decode(cipher.trim()).map_err(|_| "密文不是有效的 Base64 文本".to_string())?;
  let (actual_id, payload) = decode_envelope(&bytes)
    .ok_or_else(|| "密文格式无效：不是本应用生成的密文，或内容已损坏".to_string())?;

  if actual_id != spec.id {
    return Err(algorithm_mismatch(actual_id));
  }

  let plain = decrypt_payload(spec.id, payload, key)?;
  String::from_utf8(plain).map_err(|_| "解密结果不是有效的 UTF-8 文本".to_string())
}

#[derive(Debug, Clone, Copy)]
pub struct FileProgress {
  pub stage: &'static str,
  pub progress: f64,
  pub processed: u64,
  pub total: u64,
}

fn read_file_with_progress<F>(
  input_path: &str,
  report: &mut F,
) -> Result<(Vec<u8>, u64), String>
where
  F: FnMut(FileProgress),
{
  let file = fs::File::open(input_path)
    .map_err(|error| format!("无法读取文件 {input_path}：{error}"))?;
  let total = file.metadata().map(|metadata| metadata.len()).unwrap_or(0);
  let mut reader = BufReader::new(file);
  let mut data = Vec::with_capacity(usize::try_from(total).unwrap_or(0));
  let mut buffer = vec![0u8; 1024 * 1024];
  let mut processed = 0u64;

  report(FileProgress {
    stage: "read",
    progress: 0.0,
    processed: 0,
    total,
  });

  loop {
    let read = reader
      .read(&mut buffer)
      .map_err(|error| format!("无法读取文件 {input_path}：{error}"))?;

    if read == 0 {
      break;
    }

    data.extend_from_slice(&buffer[..read]);
    processed += read as u64;
    let ratio = if total == 0 {
      1.0
    } else {
      processed as f64 / total as f64
    };

    report(FileProgress {
      stage: "read",
      progress: ratio * FILE_READ_PROGRESS_END,
      processed,
      total,
    });
  }

  Ok((data, total))
}

/// 读取文件并用指定算法加密，同时通过回调报告真实的处理阶段与字节进度。
pub fn encrypt_file_with_progress<F>(
  algorithm_id: &str,
  key: &str,
  input_path: &str,
  output_path: &str,
  mut on_progress: F,
) -> Result<(), String>
where
  F: FnMut(FileProgress),
{
  let mut last_stage: &'static str = "";
  let mut last_percent = -1i32;
  let mut report = |progress: FileProgress| {
    let percent = progress.progress.floor() as i32;

    if progress.stage != last_stage || percent != last_percent {
      last_stage = progress.stage;
      last_percent = percent;
      on_progress(progress);
    }
  };

  let (input, _) = read_file_with_progress(input_path, &mut report)?;
  let input_len = input.len() as u64;
  report(FileProgress {
    stage: "encrypt",
    progress: FILE_READ_PROGRESS_END,
    processed: 0,
    total: input_len,
  });
  let encrypted = encrypt_bytes(algorithm_id, &input, key)?;
  report(FileProgress {
    stage: "encrypt",
    progress: FILE_CRYPTO_PROGRESS_END,
    processed: input_len,
    total: input_len,
  });
  let output_len = encrypted.len() as u64;

  super::write_bytes_atomic_with_progress(Path::new(output_path), &encrypted, |written, total| {
    let ratio = if total == 0 {
      1.0
    } else {
      written as f64 / total as f64
    };

    report(FileProgress {
      stage: "write",
      progress: FILE_CRYPTO_PROGRESS_END
        + ratio * (100.0 - FILE_CRYPTO_PROGRESS_END),
      processed: written,
      total,
    });
  })
  .map_err(|error| format!("无法写入文件 {output_path}：{error}"))?;

  report(FileProgress {
    stage: "done",
    progress: 100.0,
    processed: output_len,
    total: output_len,
  });
  Ok(())
}

/// 读取文件并用指定算法解密，同时通过回调报告真实的处理阶段与字节进度。
pub fn decrypt_file_with_progress<F>(
  algorithm_id: &str,
  key: &str,
  input_path: &str,
  output_path: &str,
  mut on_progress: F,
) -> Result<(), String>
where
  F: FnMut(FileProgress),
{
  let mut last_stage: &'static str = "";
  let mut last_percent = -1i32;
  let mut report = |progress: FileProgress| {
    let percent = progress.progress.floor() as i32;

    if progress.stage != last_stage || percent != last_percent {
      last_stage = progress.stage;
      last_percent = percent;
      on_progress(progress);
    }
  };

  let (input, _) = read_file_with_progress(input_path, &mut report)?;
  let input_len = input.len() as u64;
  report(FileProgress {
    stage: "decrypt",
    progress: FILE_READ_PROGRESS_END,
    processed: 0,
    total: input_len,
  });
  let decrypted = decrypt_bytes(algorithm_id, &input, key)?;
  report(FileProgress {
    stage: "decrypt",
    progress: FILE_CRYPTO_PROGRESS_END,
    processed: input_len,
    total: input_len,
  });
  let output_len = decrypted.len() as u64;

  super::write_bytes_atomic_with_progress(Path::new(output_path), &decrypted, |written, total| {
    let ratio = if total == 0 {
      1.0
    } else {
      written as f64 / total as f64
    };

    report(FileProgress {
      stage: "write",
      progress: FILE_CRYPTO_PROGRESS_END
        + ratio * (100.0 - FILE_CRYPTO_PROGRESS_END),
      processed: written,
      total,
    });
  })
  .map_err(|error| format!("无法写入文件 {output_path}：{error}"))?;

  report(FileProgress {
    stage: "done",
    progress: 100.0,
    processed: output_len,
    total: output_len,
  });
  Ok(())
}

/// 读取文件并用指定算法加密，再以原子方式写入目标路径。
#[allow(dead_code)]
pub fn encrypt_file(
  algorithm_id: &str,
  key: &str,
  input_path: &str,
  output_path: &str,
) -> Result<(), String> {
  encrypt_file_with_progress(algorithm_id, key, input_path, output_path, |_| {})
}

/// 读取文件并用指定算法解密，再以原子方式写入目标路径。
#[allow(dead_code)]
pub fn decrypt_file(
  algorithm_id: &str,
  key: &str,
  input_path: &str,
  output_path: &str,
) -> Result<(), String> {
  decrypt_file_with_progress(algorithm_id, key, input_path, output_path, |_| {})
}

#[cfg(test)]
mod tests {
  use super::*;

  const SAMPLE_TEXT: &str = "Hello, 世界! 🔐\nsecond line";

  #[test]
  fn all_text_algorithms_roundtrip() {
    let cases = [
      ("aes-256-gcm", "password"),
      ("xchacha20-poly1305", "password"),
      ("aes-256-cbc-hmac", "password"),
      ("sm4-cbc-hmac", "password"),
      ("aes-256-cbc", "password"),
      ("aes-128-ecb", "password"),
      ("des-cbc", "password"),
      ("3des-cbc", "password"),
      ("rc4", "password"),
      ("xor", "password"),
      ("vigenere", "LEMON"),
      ("caesar", "3"),
      ("rot13", ""),
      ("atbash", ""),
      ("base64", ""),
      ("hex", ""),
    ];

    for (algorithm_id, key) in cases {
      let cipher = encrypt_text(algorithm_id, SAMPLE_TEXT, key)
        .unwrap_or_else(|error| panic!("{algorithm_id} encrypt failed: {error}"));
      let plain = decrypt_text(algorithm_id, &cipher, key)
        .unwrap_or_else(|error| panic!("{algorithm_id} decrypt failed: {error}"));
      assert_eq!(plain, SAMPLE_TEXT, "algorithm {algorithm_id}");
    }
  }

  #[test]
  fn all_file_algorithms_roundtrip() {
    let binary: Vec<u8> = (0..257).map(|index| ((index * 37) & 0xff) as u8).collect();
    let cases = [
      ("aes-256-gcm", "password"),
      ("xchacha20-poly1305", "password"),
      ("aes-256-cbc-hmac", "password"),
      ("sm4-cbc-hmac", "password"),
      ("aes-256-cbc", "password"),
      ("aes-128-ecb", "password"),
      ("des-cbc", "password"),
      ("3des-cbc", "password"),
      ("rc4", "password"),
      ("xor", "password"),
      ("base64", ""),
      ("hex", ""),
      ("aes-cbc-legacy", "legacy-pass"),
    ];

    for (algorithm_id, key) in cases {
      let cipher = encrypt_bytes(algorithm_id, &binary, key)
        .unwrap_or_else(|error| panic!("{algorithm_id} encrypt failed: {error}"));
      assert_ne!(cipher, binary);
      let plain = decrypt_bytes(algorithm_id, &cipher, key)
        .unwrap_or_else(|error| panic!("{algorithm_id} decrypt failed: {error}"));
      assert_eq!(plain, binary, "algorithm {algorithm_id}");
    }
  }

  #[test]
  fn secure_algorithms_detect_wrong_password_and_tampering() {
    for algorithm_id in [
      "aes-256-gcm",
      "xchacha20-poly1305",
      "aes-256-cbc-hmac",
      "sm4-cbc-hmac",
    ] {
      let cipher = encrypt_text(algorithm_id, SAMPLE_TEXT, "correct").unwrap();
      assert!(decrypt_text(algorithm_id, &cipher, "wrong").is_err(), "{algorithm_id} wrong password");

      let mut bytes = base64_decode(&cipher).unwrap();
      let last = bytes.len() - 1;
      bytes[last] ^= 1;
      let tampered = base64_encode(&bytes);
      assert!(decrypt_text(algorithm_id, &tampered, "correct").is_err(), "{algorithm_id} tampered");
    }
  }

  #[test]
  fn asymmetric_algorithms_roundtrip_and_detect_tampering() {
    let binary: Vec<u8> = (0..257).map(|index| ((index * 37) & 0xff) as u8).collect();

    for algorithm_id in ["rsa-oaep-sha256", "sm2"] {
      let keypair = generate_keypair(algorithm_id).unwrap();
      let cipher =
        encrypt_text(algorithm_id, SAMPLE_TEXT, &keypair.public_key).unwrap();
      assert_eq!(
        decrypt_text(algorithm_id, &cipher, &keypair.private_key).unwrap(),
        SAMPLE_TEXT
      );

      let cipher_bytes = encrypt_bytes(algorithm_id, &binary, &keypair.public_key).unwrap();
      assert_eq!(
        decrypt_bytes(algorithm_id, &cipher_bytes, &keypair.private_key).unwrap(),
        binary
      );

      let wrong = generate_keypair(algorithm_id).unwrap();
      assert!(decrypt_text(algorithm_id, &cipher, &wrong.private_key).is_err());

      let mut tampered = base64_decode(&cipher).unwrap();
      let last = tampered.len() - 1;
      tampered[last] ^= 1;
      assert!(decrypt_text(algorithm_id, &base64_encode(&tampered), &keypair.private_key).is_err());
    }
  }

  #[test]
  fn ecdh_hybrid_algorithms_roundtrip_text_and_bytes() {
    let data: Vec<u8> = (0..257).map(|index| ((index * 53) & 0xff) as u8).collect();

    for algorithm_id in ["ecdh-p256", "ecdh-p384", "ecdh-secp256k1"] {
      let keypair = generate_keypair(algorithm_id).unwrap();
      let cipher = encrypt_text(algorithm_id, SAMPLE_TEXT, &keypair.public_key).unwrap();
      assert_eq!(
        decrypt_text(algorithm_id, &cipher, &keypair.private_key).unwrap(),
        SAMPLE_TEXT
      );

      let cipher_bytes = encrypt_bytes(algorithm_id, &data, &keypair.public_key).unwrap();
      assert_eq!(
        decrypt_bytes(algorithm_id, &cipher_bytes, &keypair.private_key).unwrap(),
        data
      );

      let wrong = generate_keypair(algorithm_id).unwrap();
      assert!(decrypt_text(algorithm_id, &cipher, &wrong.private_key).is_err());

      let mut tampered = cipher_bytes;
      let last = tampered.len() - 1;
      tampered[last] ^= 1;
      assert!(decrypt_bytes(algorithm_id, &tampered, &keypair.private_key).is_err());
    }
  }

  #[test]
  fn algorithm_mismatch_is_reported() {
    let cipher = encrypt_text("aes-256-gcm", "hello", "secret").unwrap();
    let error = decrypt_text("xchacha20-poly1305", &cipher, "secret").unwrap_err();
    assert!(error.contains("AES-256-GCM"), "{error}");
  }

  #[test]
  fn base64_and_classical_outputs_match_expected_values() {
    assert_eq!(encrypt_text("base64", "hello", "").unwrap(), "aGVsbG8=");
    assert_eq!(encrypt_text("hex", "hello", "").unwrap(), "68656c6c6f");
    assert_eq!(encrypt_text("caesar", "abcXYZ", "3").unwrap(), "defABC");
    assert_eq!(encrypt_text("rot13", "Hello, World!", "").unwrap(), "Uryyb, Jbeyq!");
    assert_eq!(encrypt_text("atbash", "Hello", "").unwrap(), "Svool");
    assert_eq!(encrypt_text("vigenere", "ATTACKATDAWN", "LEMON").unwrap(), "LXFOPVEFRNHR");
    assert_eq!(decrypt_text("vigenere", "LXFOPVEFRNHR", "LEMON").unwrap(), "ATTACKATDAWN");
  }

  #[test]
  fn legacy_encrypt_matches_known_chunk_layout() {
    let plain = vec![b'a'; 600];
    let cipher = encrypt_bytes("aes-cbc-legacy", &plain, "password").unwrap();
    // 600 = 512 + 88，第一块密文 528 字节，第二块补位到 96 字节
    assert_eq!(cipher.len(), 528 + 96);
    assert_eq!(decrypt_bytes("aes-cbc-legacy", &cipher, "password").unwrap(), plain);
    assert!(decrypt_bytes("aes-cbc-legacy", &cipher[..cipher.len() - 1], "password").is_err());
  }

  #[test]
  fn file_encrypt_and_decrypt_helpers_use_atomic_write() {
    let nonce = std::time::SystemTime::now()
      .duration_since(std::time::UNIX_EPOCH)
      .unwrap()
      .as_nanos();
    let dir = std::env::temp_dir().join(format!("eagle-crypto-test-{nonce}"));
    fs::create_dir_all(&dir).unwrap();
    let input = dir.join("input.bin");
    let encrypted = dir.join("input.bin.enc");
    let decrypted = dir.join("input.out");
    fs::write(&input, b"file crypto rust").unwrap();

    encrypt_file("aes-256-gcm", "secret", input.to_str().unwrap(), encrypted.to_str().unwrap()).unwrap();
    decrypt_file("aes-256-gcm", "secret", encrypted.to_str().unwrap(), decrypted.to_str().unwrap()).unwrap();
    assert_eq!(fs::read(&decrypted).unwrap(), b"file crypto rust");

    fs::remove_dir_all(&dir).unwrap();
  }

  #[test]
  fn file_progress_reports_real_stages_and_bytes() {
    let nonce = std::time::SystemTime::now()
      .duration_since(std::time::UNIX_EPOCH)
      .unwrap()
      .as_nanos();
    let dir = std::env::temp_dir().join(format!(
      "eagle-crypto-progress-{}-{nonce}",
      std::process::id()
    ));
    fs::create_dir_all(&dir).unwrap();
    let input_path = dir.join("input.bin");
    let encrypted_path = dir.join("input.bin.enc");
    let decrypted_path = dir.join("input.out");
    let input: Vec<u8> = (0..3 * 1024 * 1024 + 17)
      .map(|index| ((index * 31) & 0xff) as u8)
      .collect();
    fs::write(&input_path, &input).unwrap();

    let mut encrypt_events = Vec::new();
    encrypt_file_with_progress(
      "xor",
      "progress-key",
      input_path.to_str().unwrap(),
      encrypted_path.to_str().unwrap(),
      |progress| encrypt_events.push(progress),
    )
    .unwrap();

    assert!(!encrypt_events.is_empty());
    assert!(encrypt_events.iter().any(|progress| progress.stage == "read"));
    assert!(encrypt_events.iter().any(|progress| progress.stage == "encrypt"));
    assert!(encrypt_events.iter().any(|progress| progress.stage == "write"));
    assert!(encrypt_events
      .windows(2)
      .all(|pair| pair[1].progress >= pair[0].progress));
    assert_eq!(
      encrypt_events
        .iter()
        .filter(|progress| progress.stage == "read")
        .last()
        .unwrap()
        .processed,
      input.len() as u64
    );
    let last = encrypt_events.last().unwrap();
    assert_eq!(last.stage, "done");
    assert_eq!(last.progress, 100.0);

    let mut decrypt_events = Vec::new();
    decrypt_file_with_progress(
      "xor",
      "progress-key",
      encrypted_path.to_str().unwrap(),
      decrypted_path.to_str().unwrap(),
      |progress| decrypt_events.push(progress),
    )
    .unwrap();

    assert!(decrypt_events.iter().any(|progress| progress.stage == "decrypt"));
    assert_eq!(decrypt_events.last().unwrap().stage, "done");
    assert_eq!(decrypt_events.last().unwrap().progress, 100.0);
    assert_eq!(fs::read(&decrypted_path).unwrap(), input);

    fs::remove_dir_all(&dir).unwrap();
  }

  #[test]
  fn cross_language_fixture_is_compatible() {
    let raw = include_str!("../../../tests/fixtures/cross-language.json");
    let value: serde_json::Value = serde_json::from_str(raw).unwrap();
    let message = value["message"].as_str().unwrap();
    let key = value["key"].as_str().unwrap();

    for (algorithm_id, cipher) in value["encryption"]["tsToRust"].as_object().unwrap() {
      let plain = decrypt_text(algorithm_id, cipher.as_str().unwrap(), key)
        .unwrap_or_else(|error| panic!("{algorithm_id}: {error}"));
      assert_eq!(plain, message, "{algorithm_id}");
    }

    let legacy = &value["legacy"];
    let legacy_plain = base64_decode(legacy["plainBase64"].as_str().unwrap()).unwrap();
    let legacy_cipher = base64_decode(legacy["tsToRust"].as_str().unwrap()).unwrap();
    assert_eq!(
      decrypt_bytes(
        "aes-cbc-legacy",
        &legacy_cipher,
        legacy["key"].as_str().unwrap()
      )
      .unwrap(),
      legacy_plain
    );

    let signature_message = value["signatures"]["message"].as_str().unwrap();

    for (algorithm_id, item) in value["signatures"]["tsToRust"].as_object().unwrap() {
      let public_key = String::from_utf8(
        base64_decode(item["publicKeyBase64"].as_str().unwrap()).unwrap(),
      )
      .unwrap();
      let valid = signature::verify(
        algorithm_id,
        &public_key,
        signature_message,
        item["signature"].as_str().unwrap(),
      )
      .unwrap_or_else(|error| panic!("{algorithm_id}: {error}"));
      assert!(valid, "{algorithm_id}");
    }

    let asymmetric_message = value["asymmetric"]["message"].as_str().unwrap();

    for (algorithm_id, item) in value["asymmetric"]["tsToRust"].as_object().unwrap() {
      let private_key = String::from_utf8(
        base64_decode(item["privateKeyBase64"].as_str().unwrap()).unwrap(),
      )
      .unwrap();
      let plain = decrypt_text(
        algorithm_id,
        item["ciphertext"].as_str().unwrap(),
        &private_key,
      )
      .unwrap_or_else(|error| panic!("{algorithm_id}: {error}"));
      assert_eq!(plain, asymmetric_message, "{algorithm_id}");
    }

    if let Some(ecdh_items) = value.get("ecdh").and_then(|ecdh| ecdh["tsToRust"].as_object()) {
      for (algorithm_id, item) in ecdh_items {
        let private_key = String::from_utf8(
          base64_decode(item["privateKeyBase64"].as_str().unwrap()).unwrap(),
        )
        .unwrap();
        let public_key = String::from_utf8(
          base64_decode(item["publicKeyBase64"].as_str().unwrap()).unwrap(),
        )
        .unwrap();
        let shared = ecdh::compute_shared_secret(algorithm_id, &private_key, &public_key)
          .unwrap_or_else(|error| panic!("{algorithm_id}: {error}"));
        assert_eq!(shared, item["sharedSecret"].as_str().unwrap(), "{algorithm_id}");
      }
    }
  }

}
