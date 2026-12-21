import { p256, p384 } from '@noble/curves/nist.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { gcm } from '@noble/ciphers/aes.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { base64Decode, base64Encode, concatBytes, utf8ToBytes } from '../crypto/bytes';
import { CryptoError } from '../crypto/errors';
import { normalizeSignatureKey } from '../crypto/keyFormats';
import { generateSignatureKeyPair } from '../signature';

export type EcdhAlgorithmId = 'ecdh-p256' | 'ecdh-p384' | 'ecdh-secp256k1';

export interface EcdhAlgorithmMeta {
  id: EcdhAlgorithmId;
  name: string;
  secure: boolean;
  securityNote: string;
  description: string;
  privateKeyPlaceholder: string;
  publicKeyPlaceholder: string;
}

export interface EcdhKeyPair {
  privateKey: string;
  publicKey: string;
}

const ECDSA_ALGORITHM: Record<EcdhAlgorithmId, 'ecdsa-p256' | 'ecdsa-p384' | 'ecdsa-secp256k1'> = {
  'ecdh-p256': 'ecdsa-p256',
  'ecdh-p384': 'ecdsa-p384',
  'ecdh-secp256k1': 'ecdsa-secp256k1',
};

const ECDH_FORMAT_VERSION = 1;
const ECDH_SALT_LENGTH = 16;
const ECDH_NONCE_LENGTH = 12;
const ECDH_GCM_TAG_LENGTH = 16;
const ECDH_KDF_INFO = utf8ToBytes('eagle-crypto-ecdh-v1');

export const ECDH_ALGORITHMS: readonly EcdhAlgorithmMeta[] = [
  {
    id: 'ecdh-p256',
    name: 'ECDH P-256',
    secure: true,
    securityNote: '推荐使用：NIST P-256 曲线上的 ECDH 密钥协商，约 128 位安全强度。请确认对方公钥来源可信，避免中间人替换公钥；共享密钥在使用前建议再经过 KDF 派生。',
    description: '椭圆曲线 Diffie-Hellman 密钥协商（P-256）。自己的私钥与对方公钥可得到相同的共享密钥，输出为共享点的 x 坐标（Base64）。',
    privateKeyPlaceholder: 'Base64 编码的 32 字节私钥，或 PKCS#8 / SEC1 PEM',
    publicKeyPlaceholder: 'Base64 未压缩公钥、PUBLIC KEY PEM 或 X.509 证书（PEM）',
  },
  {
    id: 'ecdh-p384',
    name: 'ECDH P-384',
    secure: true,
    securityNote: '推荐使用：NIST P-384 曲线上的 ECDH 密钥协商，约 192 位安全强度。请确认对方公钥来源可信，避免中间人替换公钥；共享密钥在使用前建议再经过 KDF 派生。',
    description: '椭圆曲线 Diffie-Hellman 密钥协商（P-384）。自己的私钥与对方公钥可得到相同的共享密钥，输出为共享点的 x 坐标（Base64）。',
    privateKeyPlaceholder: 'Base64 编码的 48 字节私钥，或 PKCS#8 / SEC1 PEM',
    publicKeyPlaceholder: 'Base64 未压缩公钥、PUBLIC KEY PEM 或 X.509 证书（PEM）',
  },
  {
    id: 'ecdh-secp256k1',
    name: 'ECDH secp256k1',
    secure: true,
    securityNote: '推荐使用：secp256k1 曲线上的 ECDH 密钥协商，约 128 位安全强度。请确认对方公钥来源可信，避免中间人替换公钥；共享密钥在使用前建议再经过 KDF 派生。',
    description: '椭圆曲线 Diffie-Hellman 密钥协商（secp256k1）。自己的私钥与对方公钥可得到相同的共享密钥，输出为共享点的 x 坐标（Base64）。',
    privateKeyPlaceholder: 'Base64 编码的 32 字节私钥，或 PKCS#8 / SEC1 PEM',
    publicKeyPlaceholder: 'Base64 未压缩公钥、PUBLIC KEY PEM 或 X.509 证书（PEM）',
  },
];

export function getEcdhAlgorithm(algorithmId: string): EcdhAlgorithmMeta {
  const algorithm = ECDH_ALGORITHMS.find((item) => item.id === algorithmId);

  if (!algorithm) {
    throw new CryptoError(`未知的密钥协商算法：${algorithmId}`);
  }

  return algorithm;
}

function signatureAlgorithmFor(algorithmId: string): 'ecdsa-p256' | 'ecdsa-p384' | 'ecdsa-secp256k1' {
  const algorithm = getEcdhAlgorithm(algorithmId);

  return ECDSA_ALGORITHM[algorithm.id];
}

export function normalizeEcdhKey(
  algorithmId: string,
  role: 'public' | 'private',
  input: string,
): string {
  return normalizeSignatureKey(signatureAlgorithmFor(algorithmId), role, input);
}

export function generateEcdhKeyPair(algorithmId: string): EcdhKeyPair {
  return generateSignatureKeyPair(signatureAlgorithmFor(algorithmId));
}

function sharedSecretX(algorithmId: EcdhAlgorithmId, privateBytes: Uint8Array, publicBytes: Uint8Array): Uint8Array {
  try {
    const sharedPoint = algorithmId === 'ecdh-p256'
      ? p256.getSharedSecret(privateBytes, publicBytes, true)
      : algorithmId === 'ecdh-p384'
        ? p384.getSharedSecret(privateBytes, publicBytes, true)
        : secp256k1.getSharedSecret(privateBytes, publicBytes, true);

    // noble 返回压缩点（前缀 + x 坐标）；ECDH 共享密钥取 x 坐标。
    return sharedPoint.slice(1);
  } catch {
    throw new CryptoError('共享密钥计算失败：请检查私钥与公钥是否匹配');
  }
}

export function computeSharedSecret(
  algorithmId: string,
  privateKey: string,
  publicKey: string,
): string {
  const algorithm = getEcdhAlgorithm(algorithmId);
  const normalizedPrivateKey = normalizeEcdhKey(algorithm.id, 'private', privateKey);
  const normalizedPublicKey = normalizeEcdhKey(algorithm.id, 'public', publicKey);
  const privateBytes = base64Decode(normalizedPrivateKey);
  const publicBytes = base64Decode(normalizedPublicKey);

  return base64Encode(sharedSecretX(algorithm.id, privateBytes, publicBytes));
}

function deriveAesKey(shared: Uint8Array, salt: Uint8Array): Uint8Array {
  return hkdf(sha256, shared, salt, ECDH_KDF_INFO, 32);
}

/** 使用接收方公钥 / 证书进行 ECDH 混合加密：临时 ECDH 密钥 + AES-256-GCM。 */
export function encryptEcdhPayload(
  algorithmId: string,
  plain: Uint8Array,
  publicKeyOrCertificate: string,
): Uint8Array {
  const algorithm = getEcdhAlgorithm(algorithmId);
  const normalizedPublicKey = normalizeEcdhKey(algorithm.id, 'public', publicKeyOrCertificate);
  const recipientPublicKey = base64Decode(normalizedPublicKey);
  const ephemeralKeyPair = generateEcdhKeyPair(algorithm.id);
  const ephemeralPrivateKey = base64Decode(ephemeralKeyPair.privateKey);
  const ephemeralPublicKey = base64Decode(ephemeralKeyPair.publicKey);

  if (ephemeralPublicKey.length > 0xffff) {
    throw new CryptoError('临时公钥长度无效');
  }

  const sharedSecret = sharedSecretX(algorithm.id, ephemeralPrivateKey, recipientPublicKey);
  const salt = randomBytes(ECDH_SALT_LENGTH);
  const nonce = randomBytes(ECDH_NONCE_LENGTH);
  const key = deriveAesKey(sharedSecret, salt);
  const ciphertext = gcm(key, nonce).encrypt(plain);

  return concatBytes(
    new Uint8Array([
      ECDH_FORMAT_VERSION,
      (ephemeralPublicKey.length >> 8) & 0xff,
      ephemeralPublicKey.length & 0xff,
    ]),
    ephemeralPublicKey,
    salt,
    nonce,
    ciphertext,
  );
}

/** 使用接收方私钥解密 ECDH 混合加密载荷。 */
export function decryptEcdhPayload(
  algorithmId: string,
  payload: Uint8Array,
  privateKey: string,
): Uint8Array {
  const algorithm = getEcdhAlgorithm(algorithmId);
  const normalizedPrivateKey = normalizeEcdhKey(algorithm.id, 'private', privateKey);

  if (
    payload.length
    < 3 + ECDH_SALT_LENGTH + ECDH_NONCE_LENGTH + ECDH_GCM_TAG_LENGTH
  ) {
    throw new CryptoError('密文长度不足或已损坏');
  }

  if (payload[0] !== ECDH_FORMAT_VERSION) {
    throw new CryptoError('密文格式版本不受支持');
  }

  const ephemeralLength = (payload[1] << 8) | payload[2];
  const ephemeralStart = 3;
  const ephemeralEnd = ephemeralStart + ephemeralLength;
  const saltEnd = ephemeralEnd + ECDH_SALT_LENGTH;
  const nonceEnd = saltEnd + ECDH_NONCE_LENGTH;

  if (ephemeralLength === 0 || nonceEnd + ECDH_GCM_TAG_LENGTH > payload.length) {
    throw new CryptoError('密文长度不足或已损坏');
  }

  const ephemeralPublicKey = payload.slice(ephemeralStart, ephemeralEnd);
  const salt = payload.slice(ephemeralEnd, saltEnd);
  const nonce = payload.slice(saltEnd, nonceEnd);
  const ciphertext = payload.slice(nonceEnd);
  const sharedSecret = sharedSecretX(
    algorithm.id,
    base64Decode(normalizedPrivateKey),
    ephemeralPublicKey,
  );
  const key = deriveAesKey(sharedSecret, salt);

  try {
    return gcm(key, nonce).decrypt(ciphertext);
  } catch {
    throw new CryptoError('解密失败：私钥错误或密文已被篡改');
  }
}
