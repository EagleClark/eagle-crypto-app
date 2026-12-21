use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;

use super::decode_der_or_pem;
use super::signature::{generate_keypair as generate_signature_keypair, SignatureKeyPair};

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

}
