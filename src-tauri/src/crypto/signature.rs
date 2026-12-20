use base64::{engine::general_purpose::STANDARD, Engine as _};
use ed25519_dalek::{
  Signature as EdSignature, SigningKey as EdSigningKey, VerifyingKey as EdVerifyingKey,
};
use hmac::{Hmac, KeyInit, Mac};
use p256::ecdsa::{
  Signature as P256Signature, SigningKey as P256SigningKey, VerifyingKey as P256VerifyingKey,
};
use p384::ecdsa::{
  Signature as P384Signature, SigningKey as P384SigningKey, VerifyingKey as P384VerifyingKey,
};
use k256::ecdsa::{
  Signature as K256Signature, SigningKey as K256SigningKey, VerifyingKey as K256VerifyingKey,
};
use serde::Serialize;
use sha2::Sha256;
use sm2::dsa::signature::{Signer as Sm2Signer, Verifier as Sm2Verifier};
use sm2::elliptic_curve::sec1::ToSec1Point;

use super::{decode_der_or_pem, hex_decode, hex_encode, pem_encode, random_bytes};

const SM2_USER_ID: &str = "1234567812345678";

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
    "ed25519"
    | "ecdsa-p256"
    | "ecdsa-p384"
    | "ecdsa-secp256k1"
    | "rsa-pss-sha256"
    | "sm2"
    | "hmac-sha256" => Ok(()),
    _ => Err(format!("未知的签名算法：{algorithm_id}")),
  }
}

fn decode_fixed_key(input: &str, length: usize, label: &str) -> Result<Vec<u8>, String> {
  let bytes = decode_der_or_pem(input)?;

  if bytes.len() != length {
    return Err(format!("{label}必须是 {length} 字节的 Base64 编码"));
  }

  Ok(bytes)
}

pub fn generate_keypair(algorithm_id: &str) -> Result<SignatureKeyPair, String> {
  validate_algorithm(algorithm_id)?;
  use rsa::pkcs8::{EncodePrivateKey, EncodePublicKey};
  use rsa::{Generate, PrivateKey};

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
          public_key: encode(public_key.as_bytes()),
        });
      }
    },
    "ecdsa-p384" => loop {
      let secret = random_bytes(48)?;

      if let Ok(signing_key) = P384SigningKey::from_slice(&secret) {
        let public_key = signing_key.verifying_key().to_sec1_point(false);

        return Ok(SignatureKeyPair {
          private_key: encode(&secret),
          public_key: encode(public_key.as_bytes()),
        });
      }
    },
    "ecdsa-secp256k1" => loop {
      let secret = random_bytes(32)?;

      if let Ok(signing_key) = K256SigningKey::from_slice(&secret) {
        let public_key = signing_key.verifying_key().to_sec1_point(false);

        return Ok(SignatureKeyPair {
          private_key: encode(&secret),
          public_key: encode(public_key.as_bytes()),
        });
      }
    },
    "rsa-pss-sha256" => {
      let private_key = PrivateKey::generate();
      let private_der = private_key
        .to_pkcs8_der()
        .map_err(|error| format!("无法导出 RSA 私钥：{error}"))?;
      let public_der = private_key
        .to_public_key()
        .to_public_key_der()
        .map_err(|error| format!("无法导出 RSA 公钥：{error}"))?;

      Ok(SignatureKeyPair {
        private_key: pem_encode("PRIVATE KEY", private_der.as_bytes()),
        public_key: pem_encode("PUBLIC KEY", public_der.as_bytes()),
      })
    }
    "sm2" => loop {
      let secret = random_bytes(32)?;

      if let Ok(secret_key) = sm2::SecretKey::from_slice(&secret) {
        let public_key = secret_key.public_key().to_sec1_point(false);

        return Ok(SignatureKeyPair {
          private_key: hex_encode(secret_key.to_bytes().as_slice()),
          public_key: hex_encode(public_key.as_bytes()),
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
      let bytes = decode_fixed_key(private_key, 32, "Ed25519 私钥")?;
      let secret: [u8; 32] = bytes.try_into().map_err(|_| "Ed25519 私钥格式无效".to_string())?;
      let signing_key = EdSigningKey::from_bytes(&secret);
      let signature = signing_key.sign(message.as_bytes());
      Ok(encode(&signature.to_bytes()))
    }
    "ecdsa-p256" => {
      let bytes = decode_fixed_key(private_key, 32, "P-256 私钥")?;
      let signing_key = P256SigningKey::from_slice(&bytes)
        .map_err(|_| "P-256 私钥必须是 32 字节的 Base64 编码".to_string())?;
      let signature: P256Signature = signing_key.sign(message.as_bytes());
      Ok(encode(signature.to_bytes().as_slice()))
    }
    "ecdsa-p384" => {
      let bytes = decode_fixed_key(private_key, 48, "P-384 私钥")?;
      let signing_key = P384SigningKey::from_slice(&bytes)
        .map_err(|_| "P-384 私钥必须是 48 字节的 Base64 编码".to_string())?;
      let signature: P384Signature = signing_key.sign(message.as_bytes());
      Ok(encode(signature.to_bytes().as_slice()))
    }
    "ecdsa-secp256k1" => {
      let bytes = decode_fixed_key(private_key, 32, "secp256k1 私钥")?;
      let signing_key = K256SigningKey::from_slice(&bytes)
        .map_err(|_| "secp256k1 私钥必须是 32 字节的 Base64 编码".to_string())?;
      let signature: K256Signature = signing_key.sign(message.as_bytes());
      Ok(encode(signature.to_bytes().as_slice()))
    }
    "rsa-pss-sha256" => {
      use rsa::pkcs8::DecodePrivateKey;

      let der = decode_der_or_pem(private_key)?;
      let private_key = rsa::PrivateKey::from_pkcs8_der(&der)
        .map_err(|_| "无效的 RSA 私钥".to_string())?;
      let signature = private_key
        .pss_sign::<Sha256>(message.as_bytes())
        .map_err(|_| "RSA-PSS 签名失败".to_string())?;
      Ok(encode(&signature))
    }
    "sm2" => {
      let bytes = hex_decode(private_key)?;
      let secret_key =
        sm2::SecretKey::from_slice(&bytes).map_err(|_| "无效的 SM2 私钥".to_string())?;
      let signing_key = sm2::dsa::SigningKey::new(SM2_USER_ID, &secret_key)
        .map_err(|_| "无法初始化 SM2 签名密钥".to_string())?;
      let signature: sm2::dsa::Signature = signing_key.sign(message.as_bytes());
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
      let public_array: [u8; 32] = decode_fixed_key(public_key, 32, "Ed25519 公钥")?
        .try_into()
        .map_err(|_| "Ed25519 公钥格式无效".to_string())?;
      let verifying_key =
        EdVerifyingKey::from_bytes(&public_array).map_err(|_| "无效的 Ed25519 公钥".to_string())?;
      let signature_array: [u8; 64] = decode_fixed_key(signature, 64, "Ed25519 签名")?
        .try_into()
        .map_err(|_| "Ed25519 签名格式无效".to_string())?;
      let parsed = EdSignature::from_bytes(&signature_array);
      Ok(verifying_key.verify(message.as_bytes(), &parsed).is_ok())
    }
    "ecdsa-p256" => {
      let sig_bytes = decode(signature)?;
      let verifying_key = P256VerifyingKey::from_sec1_bytes(&decode_der_or_pem(public_key)?)
        .map_err(|_| "无效的 P-256 公钥".to_string())?;
      let parsed = P256Signature::from_slice(&sig_bytes)
        .map_err(|_| "无效的 ECDSA 签名".to_string())?;
      Ok(verifying_key.verify(message.as_bytes(), &parsed).is_ok())
    }
    "ecdsa-p384" => {
      let sig_bytes = decode(signature)?;
      let verifying_key = P384VerifyingKey::from_sec1_bytes(&decode_der_or_pem(public_key)?)
        .map_err(|_| "无效的 P-384 公钥".to_string())?;
      let parsed = P384Signature::from_slice(&sig_bytes)
        .map_err(|_| "无效的 ECDSA 签名".to_string())?;
      Ok(verifying_key.verify(message.as_bytes(), &parsed).is_ok())
    }
    "ecdsa-secp256k1" => {
      let sig_bytes = decode(signature)?;
      let verifying_key = K256VerifyingKey::from_sec1_bytes(&decode_der_or_pem(public_key)?)
        .map_err(|_| "无效的 secp256k1 公钥".to_string())?;
      let parsed = K256Signature::from_slice(&sig_bytes)
        .map_err(|_| "无效的 ECDSA 签名".to_string())?;
      Ok(verifying_key.verify(message.as_bytes(), &parsed).is_ok())
    }
    "rsa-pss-sha256" => {
      use rsa::pkcs8::DecodePublicKey;

      let der = decode_der_or_pem(public_key)?;
      let public_key = rsa::PublicKey::from_public_key_der(&der)
        .map_err(|_| "无效的 RSA 公钥或证书公钥".to_string())?;
      let signature_bytes = decode(signature)?;
      Ok(public_key.pss_verify::<Sha256>(message.as_bytes(), &signature_bytes).is_ok())
    }
    "sm2" => {
      let pub_bytes = hex_decode(public_key)?;
      let verifying_key = sm2::dsa::VerifyingKey::from_sec1_bytes(SM2_USER_ID, &pub_bytes)
        .map_err(|_| "无效的 SM2 公钥".to_string())?;
      let signature_bytes = decode(signature)?;
      let parsed = sm2::dsa::Signature::from_slice(&signature_bytes)
        .map_err(|_| "无效的 SM2 签名".to_string())?;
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
    for algorithm_id in [
      "ed25519",
      "ecdsa-p256",
      "ecdsa-p384",
      "ecdsa-secp256k1",
      "rsa-pss-sha256",
      "sm2",
      "hmac-sha256",
    ] {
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
        assert!(!verify(algorithm_id, "not-base64!!", "hello 世界", &signature).unwrap());
      } else {
        assert!(verify(algorithm_id, "not-base64!!", "hello 世界", &signature).is_err());
      }
    }
  }

  #[test]
  fn tampered_signature_is_rejected() {
    for algorithm_id in [
      "ed25519",
      "ecdsa-p256",
      "ecdsa-p384",
      "ecdsa-secp256k1",
      "rsa-pss-sha256",
      "sm2",
      "hmac-sha256",
    ] {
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
    for algorithm_id in [
      "ed25519",
      "ecdsa-p256",
      "ecdsa-p384",
      "ecdsa-secp256k1",
      "rsa-pss-sha256",
      "sm2",
      "hmac-sha256",
    ] {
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
