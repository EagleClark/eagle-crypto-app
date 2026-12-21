import { p256, p384 } from '@noble/curves/nist.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { base64Decode, base64Encode } from '../crypto/bytes';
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
