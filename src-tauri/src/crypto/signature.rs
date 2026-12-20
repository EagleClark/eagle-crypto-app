use base64::{engine::general_purpose::STANDARD, Engine as _};
use ed25519_dalek::{
  Signature as EdSignature, Signer as _, SigningKey as EdSigningKey, Verifier as _,
  VerifyingKey as EdVerifyingKey,
};
use hmac::{Hmac, KeyInit, Mac};
use p256::ecdsa::{
  Signature as P256Signature, SigningKey as P256SigningKey, VerifyingKey as P256VerifyingKey,
};
use serde::Serialize;
use sha2::Sha256;

use super::random_bytes;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignatureKeyPair {
  pub private_key: String,
  pub public_key: String,
}

fn encode(data: &[u8]) -> String {
  STANDARD.encode(data)
}

fn decode(input: &str) -> Result<Vec<u8>, String> {
  STANDARD
    .decode(input.trim().as_bytes())
    .map_err(|_| "不是有效的 Base64 文本".to_string())
}

fn validate_algorithm(algorithm_id: &str) -> Result<(), String> {
  match algorithm_id {
    "ed25519" | "ecdsa-p256" | "hmac-sha256" => Ok(()),
    _ => Err(format!("未知的签名算法：{algorithm_id}")),
  }
}

pub fn generate_keypair(algorithm_id: &str) -> Result<SignatureKeyPair, String> {
  validate_algorithm(algorithm_id)?;

  match algorithm_id {
    "ed25519" => {
      let seed = random_bytes(32)?;
      let seed_array: [u8; 32] = seed
        .try_into()
        .map_err(|_| "无法生成 Ed25519 私钥".to_string())?;
      let signing_key = EdSigningKey::from_bytes(&seed_array);
      let public_key = signing_key.verifying_key().to_bytes();

      Ok(SignatureKeyPair {
        private_key: encode(&seed_array),
        public_key: encode(&public_key),
      })
    }
    "ecdsa-p256" => loop {
      let secret = random_bytes(32)?;

      if let Ok(signing_key) = P256SigningKey::from_slice(&secret) {
        let public_key = signing_key.verifying_key().to_sec1_point(false);

        return Ok(SignatureKeyPair {
          private_key: encode(&secret),
          public_key: encode(public_key.as_ref()),
        });
      }
    },
    "hmac-sha256" => {
      let secret = encode(&random_bytes(32)?);
      Ok(SignatureKeyPair {
        private_key: secret.clone(),
        public_key: secret,
      })
    }
    _ => unreachable!(),
  }
}

pub fn sign(algorithm_id: &str, private_key: &str, message: &str) -> Result<String, String> {
  validate_algorithm(algorithm_id)?;

  if private_key.is_empty() {
    return Err("请输入私钥或共享密钥".to_string());
  }

  match algorithm_id {
    "ed25519" => {
      let bytes = decode(private_key)?;
      let secret: [u8; 32] = bytes
        .try_into()
        .map_err(|_| "Ed25519 私钥必须是 32 字节的 Base64 编码".to_string())?;
      let signing_key = EdSigningKey::from_bytes(&secret);
      let signature = signing_key.sign(message.as_bytes());
      Ok(encode(&signature.to_bytes()))
    }
    "ecdsa-p256" => {
      let bytes = decode(private_key)?;
      let signing_key = P256SigningKey::from_slice(&bytes)
        .map_err(|_| "P-256 私钥必须是 32 字节的 Base64 编码".to_string())?;
      let signature: P256Signature = signing_key.sign(message.as_bytes());
      Ok(encode(signature.to_bytes().as_slice()))
    }
    "hmac-sha256" => {
      let mut mac = Hmac::<Sha256>::new_from_slice(private_key.as_bytes())
        .map_err(|_| "无效的 HMAC 密钥".to_string())?;
      mac.update(message.as_bytes());
      Ok(encode(&mac.finalize().into_bytes()))
    }
    _ => unreachable!(),
  }
}

pub fn verify(
  algorithm_id: &str,
  public_key: &str,
  message: &str,
  signature: &str,
) -> Result<bool, String> {
  validate_algorithm(algorithm_id)?;

  if public_key.is_empty() {
    return Err("请输入公钥或共享密钥".to_string());
  }

  match algorithm_id {
    "ed25519" => {
      let public_bytes = decode(public_key)?;
      let public_array: [u8; 32] = public_bytes
        .try_into()
        .map_err(|_| "Ed25519 公钥必须是 32 字节的 Base64 编码".to_string())?;
      let verifying_key = EdVerifyingKey::from_bytes(&public_array)
        .map_err(|_| "无效的 Ed25519 公钥".to_string())?;
      let signature_bytes = decode(signature)?;
      let signature_array: [u8; 64] = signature_bytes
        .try_into()
        .map_err(|_| "Ed25519 签名必须是 64 字节的 Base64 编码".to_string())?;
      let parsed = EdSignature::from_bytes(&signature_array);
      Ok(verifying_key.verify(message.as_bytes(), &parsed).is_ok())
    }
    "ecdsa-p256" => {
      let public_bytes = decode(public_key)?;
      let verifying_key = P256VerifyingKey::from_sec1_bytes(&public_bytes)
        .map_err(|_| "无效的 P-256 公钥".to_string())?;
      let signature_bytes = decode(signature)?;
      let parsed = P256Signature::from_slice(&signature_bytes)
        .map_err(|_| "无效的 ECDSA 签名".to_string())?;
      Ok(verifying_key.verify(message.as_bytes(), &parsed).is_ok())
    }
    "hmac-sha256" => {
      let signature_bytes = decode(signature)?;
      let mut mac = Hmac::<Sha256>::new_from_slice(public_key.as_bytes())
        .map_err(|_| "无效的 HMAC 密钥".to_string())?;
      mac.update(message.as_bytes());
      Ok(mac.verify_slice(&signature_bytes).is_ok())
    }
    _ => unreachable!(),
  }
}

#[tauri::command]
pub fn signature_generate_keypair(algorithm_id: String) -> Result<SignatureKeyPair, String> {
  generate_keypair(&algorithm_id)
}

#[tauri::command]
pub fn signature_sign(
  algorithm_id: String,
  private_key: String,
  message: String,
) -> Result<String, String> {
  sign(&algorithm_id, &private_key, &message)
}

#[tauri::command]
pub fn signature_verify(
  algorithm_id: String,
  public_key: String,
  message: String,
  signature: String,
) -> Result<bool, String> {
  verify(&algorithm_id, &public_key, &message, &signature)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn ed25519_matches_rfc8032_vector() {
    let seed = decode("nWGxne/9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A=").unwrap();
    let seed_array: [u8; 32] = seed.try_into().unwrap();
    let signing_key = EdSigningKey::from_bytes(&seed_array);
    let verifying_key = signing_key.verifying_key();
    let signature = signing_key.sign(b"");

    assert_eq!(
      encode(&verifying_key.to_bytes()),
      "11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo="
    );
    assert_eq!(
      encode(&signature.to_bytes()),
      "5VZDAMNgrHKQhuLMgG6CioSHfx645dl02HPgZSJJAVVfuIIVkKM7rMYeOXAc+bRr0lv18FlbviRlUUFDjnoQCw=="
    );
  }

  #[test]
  fn all_signature_algorithms_roundtrip() {
    for algorithm_id in ["ed25519", "ecdsa-p256", "hmac-sha256"] {
      let keypair = generate_keypair(algorithm_id).unwrap();
      let signature = sign(algorithm_id, &keypair.private_key, "hello 世界").unwrap();
      assert!(
        verify(algorithm_id, &keypair.public_key, "hello 世界", &signature).unwrap(),
        "{algorithm_id}"
      );
      assert!(
        !verify(algorithm_id, &keypair.public_key, "hello 世界!", &signature).unwrap(),
        "{algorithm_id} wrong message"
      );
      if algorithm_id == "hmac-sha256" {
        // HMAC 使用共享密钥，任意非空字符串都是合法密钥，但签名不匹配。
        assert!(!verify(algorithm_id, "not-base64!!", "hello 世界", &signature).unwrap());
      } else {
        assert!(verify(algorithm_id, "not-base64!!", "hello 世界", &signature).is_err());
      }
    }
  }

  #[test]
  fn tampered_signature_is_rejected() {
    for algorithm_id in ["ed25519", "ecdsa-p256", "hmac-sha256"] {
      let keypair = generate_keypair(algorithm_id).unwrap();
      let signature = sign(algorithm_id, &keypair.private_key, "message").unwrap();
      let mut bytes = decode(&signature).unwrap();
      bytes[0] ^= 1;

      assert!(
        !verify(
          algorithm_id,
          &keypair.public_key,
          "message",
          &encode(&bytes)
        )
        .unwrap(),
        "{algorithm_id}"
      );
    }
  }

  #[test]
  fn wrong_keypair_is_rejected() {
    for algorithm_id in ["ed25519", "ecdsa-p256", "hmac-sha256"] {
      let first = generate_keypair(algorithm_id).unwrap();
      let second = generate_keypair(algorithm_id).unwrap();
      let signature = sign(algorithm_id, &first.private_key, "message").unwrap();

      assert!(
        !verify(algorithm_id, &second.public_key, "message", &signature).unwrap(),
        "{algorithm_id}"
      );
    }
  }

}
