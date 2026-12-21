use base64::{engine::general_purpose::STANDARD, Engine as _};
use aes_gcm::{Aes256Gcm, Nonce as GcmNonce};
use p256::elliptic_curve::sec1::ToSec1Point;
use serde::Serialize;
use sha2::Sha256;

use super::decode_der_or_pem;
use super::signature::{generate_keypair as generate_signature_keypair, SignatureKeyPair};

const ECDH_FORMAT_VERSION: u8 = 1;
const ECDH_SALT_LENGTH: usize = 16;
const ECDH_NONCE_LENGTH: usize = 12;
const ECDH_GCM_TAG_LENGTH: usize = 16;
const ECDH_KDF_INFO: &[u8] = b"eagle-crypto-ecdh-v1";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EcdhKeyPair {
  pub private_key: String,
  pub public_key: String,
}

fn signature_algorithm(algorithm_id: &str) -> Option<&'static str> {
  match algorithm_id {
    "ecdh-p256" => Some("ecdsa-p256"),
    "ecdh-p384" => Some("ecdsa-p384"),
    "ecdh-secp256k1" => Some("ecdsa-secp256k1"),
    _ => None,
  }
}

pub fn generate_keypair(algorithm_id: &str) -> Result<EcdhKeyPair, String> {
  let ecdsa_algorithm = signature_algorithm(algorithm_id)
    .ok_or_else(|| format!("未知的密钥协商算法：{algorithm_id}"))?;
  let keypair: SignatureKeyPair = generate_signature_keypair(ecdsa_algorithm)?;

  Ok(EcdhKeyPair {
    private_key: keypair.private_key,
    public_key: keypair.public_key,
  })
}

pub fn compute_shared_secret(
  algorithm_id: &str,
  private_key: &str,
  public_key: &str,
) -> Result<String, String> {
  let private_bytes = decode_der_or_pem(private_key)?;
  let public_bytes = decode_der_or_pem(public_key)?;
  let shared = derive_shared_secret(algorithm_id, &private_bytes, &public_bytes)?;

  Ok(STANDARD.encode(shared))
}

fn derive_shared_secret(
  algorithm_id: &str,
  private_bytes: &[u8],
  public_bytes: &[u8],
) -> Result<Vec<u8>, String> {

  match algorithm_id {
    "ecdh-p256" => {
      let secret = p256::SecretKey::from_slice(private_bytes)
        .map_err(|_| "无效的 P-256 私钥".to_string())?;
      let public = p256::PublicKey::from_sec1_bytes(public_bytes)
        .map_err(|_| "无效的 P-256 公钥".to_string())?;
      Ok(p256::ecdh::diffie_hellman(secret.to_nonzero_scalar(), public.as_affine()).raw_secret_bytes().to_vec())
    }
    "ecdh-p384" => {
      let secret = p384::SecretKey::from_slice(private_bytes)
        .map_err(|_| "无效的 P-384 私钥".to_string())?;
      let public = p384::PublicKey::from_sec1_bytes(public_bytes)
        .map_err(|_| "无效的 P-384 公钥".to_string())?;
      Ok(p384::ecdh::diffie_hellman(secret.to_nonzero_scalar(), public.as_affine()).raw_secret_bytes().to_vec())
    }
    "ecdh-secp256k1" => {
      let secret = k256::SecretKey::from_slice(private_bytes)
        .map_err(|_| "无效的 secp256k1 私钥".to_string())?;
      let public = k256::PublicKey::from_sec1_bytes(public_bytes)
        .map_err(|_| "无效的 secp256k1 公钥".to_string())?;
      Ok(k256::ecdh::diffie_hellman(secret.to_nonzero_scalar(), public.as_affine()).raw_secret_bytes().to_vec())
    }
    _ => Err(format!("未知的密钥协商算法：{algorithm_id}")),
  }
}

fn random_bytes(length: usize) -> Result<Vec<u8>, String> {
  let mut buffer = vec![0u8; length];
  getrandom::fill(&mut buffer).map_err(|error| format!("无法生成安全随机数：{error}"))?;
  Ok(buffer)
}

fn hkdf_sha256(shared: &[u8], salt: &[u8]) -> Result<[u8; 32], String> {
  use hmac::{Hmac, KeyInit, Mac};

  let mut extract = Hmac::<Sha256>::new_from_slice(salt)
    .map_err(|_| "无法初始化 HKDF".to_string())?;
  extract.update(shared);
  let prk = extract.finalize().into_bytes();
  let mut expand = Hmac::<Sha256>::new_from_slice(&prk)
    .map_err(|_| "无法初始化 HKDF".to_string())?;
  expand.update(ECDH_KDF_INFO);
  expand.update(&[1]);
  let okm = expand.finalize().into_bytes();
  let mut key = [0u8; 32];
  key.copy_from_slice(&okm);
  Ok(key)
}

fn generate_ephemeral_keypair(algorithm_id: &str) -> Result<(Vec<u8>, Vec<u8>), String> {
  match algorithm_id {
    "ecdh-p256" => loop {
      let private = random_bytes(32)?;
      if let Ok(secret) = p256::SecretKey::from_slice(&private) {
        let public = secret.public_key().to_sec1_point(false).as_bytes().to_vec();
        return Ok((private, public));
      }
    },
    "ecdh-p384" => loop {
      let private = random_bytes(48)?;
      if let Ok(secret) = p384::SecretKey::from_slice(&private) {
        let public = secret.public_key().to_sec1_point(false).as_bytes().to_vec();
        return Ok((private, public));
      }
    },
    "ecdh-secp256k1" => loop {
      let private = random_bytes(32)?;
      if let Ok(secret) = k256::SecretKey::from_slice(&private) {
        let public = secret.public_key().to_sec1_point(false).as_bytes().to_vec();
        return Ok((private, public));
      }
    },
    _ => Err(format!("未知的密钥协商算法：{algorithm_id}")),
  }
}

pub fn encrypt_payload(
  algorithm_id: &str,
  plain: &[u8],
  public_key: &str,
) -> Result<Vec<u8>, String> {
  use aes_gcm::aead::{Aead, KeyInit};

  let recipient_public = decode_der_or_pem(public_key)?;
  let (ephemeral_private, ephemeral_public) = generate_ephemeral_keypair(algorithm_id)?;
  let shared = derive_shared_secret(algorithm_id, &ephemeral_private, &recipient_public)?;
  let salt = random_bytes(ECDH_SALT_LENGTH)?;
  let nonce = random_bytes(ECDH_NONCE_LENGTH)?;
  let key = hkdf_sha256(&shared, &salt)?;
  let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "无法初始化 AES-GCM".to_string())?;
  let nonce_value = GcmNonce::try_from(&nonce[..])
    .map_err(|_| "无效的 AES-GCM nonce".to_string())?;
  let ciphertext = cipher
    .encrypt(&nonce_value, plain)
    .map_err(|_| "加密失败".to_string())?;

  let mut output = Vec::with_capacity(
    1 + 2 + ephemeral_public.len() + ECDH_SALT_LENGTH + ECDH_NONCE_LENGTH + ciphertext.len(),
  );
  output.push(ECDH_FORMAT_VERSION);
  output.extend_from_slice(&(ephemeral_public.len() as u16).to_be_bytes());
  output.extend_from_slice(&ephemeral_public);
  output.extend_from_slice(&salt);
  output.extend_from_slice(&nonce);
  output.extend_from_slice(&ciphertext);
  Ok(output)
}

fn parse_payload(payload: &[u8]) -> Result<(&[u8], &[u8], &[u8], &[u8]), String> {
  if payload.len() < 1 + 2 + ECDH_SALT_LENGTH + ECDH_NONCE_LENGTH + ECDH_GCM_TAG_LENGTH {
    return Err("密文长度不足或已损坏".to_string());
  }

  if payload[0] != ECDH_FORMAT_VERSION {
    return Err("密文格式版本不受支持".to_string());
  }

  let ephemeral_length = u16::from_be_bytes([payload[1], payload[2]]) as usize;
  let ephemeral_start: usize = 3;
  let ephemeral_end = ephemeral_start
    .checked_add(ephemeral_length)
    .ok_or_else(|| "密文长度无效".to_string())?;
  let salt_end = ephemeral_end
    .checked_add(ECDH_SALT_LENGTH)
    .ok_or_else(|| "密文长度无效".to_string())?;
  let nonce_end = salt_end
    .checked_add(ECDH_NONCE_LENGTH)
    .ok_or_else(|| "密文长度无效".to_string())?;

  if ephemeral_length == 0 || nonce_end + ECDH_GCM_TAG_LENGTH > payload.len() {
    return Err("密文长度不足或已损坏".to_string());
  }

  Ok((
    &payload[ephemeral_start..ephemeral_end],
    &payload[ephemeral_end..salt_end],
    &payload[salt_end..nonce_end],
    &payload[nonce_end..],
  ))
}

pub fn decrypt_payload(
  algorithm_id: &str,
  ciphertext: &[u8],
  private_key: &str,
) -> Result<Vec<u8>, String> {
  use aes_gcm::aead::{Aead, KeyInit};

  let (ephemeral_public, salt, nonce, data) = parse_payload(ciphertext)?;
  let private_bytes = decode_der_or_pem(private_key)?;
  let shared = derive_shared_secret(algorithm_id, &private_bytes, ephemeral_public)?;
  let key = hkdf_sha256(&shared, salt)?;
  let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "无法初始化 AES-GCM".to_string())?;
  let nonce_value = GcmNonce::try_from(nonce)
    .map_err(|_| "无效的 AES-GCM nonce".to_string())?;

  cipher
    .decrypt(&nonce_value, data)
    .map_err(|_| "解密失败：私钥错误或密文已被篡改".to_string())
}

#[tauri::command]
pub fn ecdh_generate_keypair(algorithm_id: String) -> Result<EcdhKeyPair, String> {
  generate_keypair(&algorithm_id)
}

#[tauri::command]
pub fn ecdh_compute_shared_secret(
  algorithm_id: String,
  private_key: String,
  public_key: String,
) -> Result<String, String> {
  compute_shared_secret(&algorithm_id, &private_key, &public_key)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn all_ecdh_curves_derive_the_same_secret() {
    for (algorithm_id, expected_length) in [
      ("ecdh-p256", 32),
      ("ecdh-p384", 48),
      ("ecdh-secp256k1", 32),
    ] {
      let alice = generate_keypair(algorithm_id).unwrap();
      let bob = generate_keypair(algorithm_id).unwrap();
      let alice_secret = compute_shared_secret(
        algorithm_id,
        &alice.private_key,
        &bob.public_key,
      )
      .unwrap();
      let bob_secret = compute_shared_secret(
        algorithm_id,
        &bob.private_key,
        &alice.public_key,
      )
      .unwrap();

      assert_eq!(alice_secret, bob_secret, "{algorithm_id}");
      assert_eq!(STANDARD.decode(&alice_secret).unwrap().len(), expected_length);
    }
  }

  #[test]
  fn invalid_keys_and_curve_mismatches_are_rejected() {
    let p256 = generate_keypair("ecdh-p256").unwrap();
    let p384 = generate_keypair("ecdh-p384").unwrap();

    assert!(compute_shared_secret("ecdh-p256", &p256.private_key, &p384.public_key).is_err());
    assert!(compute_shared_secret("ecdh-p384", &p384.private_key, &p256.public_key).is_err());
    assert!(compute_shared_secret("ecdh-p256", "not-a-key", &p256.public_key).is_err());
    assert!(compute_shared_secret("ecdh-unknown", &p256.private_key, &p256.public_key).is_err());
  }

  #[test]
  fn ecdh_hybrid_encryption_roundtrips_and_rejects_tampering() {
    let plain = b"ECDH hybrid encryption payload";

    for algorithm_id in ["ecdh-p256", "ecdh-p384", "ecdh-secp256k1"] {
      let keypair = generate_keypair(algorithm_id).unwrap();
      let cipher = encrypt_payload(algorithm_id, plain, &keypair.public_key).unwrap();
      assert_eq!(
        decrypt_payload(algorithm_id, &cipher, &keypair.private_key).unwrap(),
        plain
      );

      let wrong = generate_keypair(algorithm_id).unwrap();
      assert!(decrypt_payload(algorithm_id, &cipher, &wrong.private_key).is_err());

      let mut tampered = cipher.clone();
      let last = tampered.len() - 1;
      tampered[last] ^= 1;
      assert!(decrypt_payload(algorithm_id, &tampered, &keypair.private_key).is_err());
    }
  }

}
