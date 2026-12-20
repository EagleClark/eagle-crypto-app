import { ed25519 } from '@noble/curves/ed25519.js';
import { p256 } from '@noble/curves/nist.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import {
  base64Decode,
  base64Encode,
  constantTimeEqual,
  utf8ToBytes,
} from '../crypto/bytes';
import { CryptoError } from '../crypto/errors';

export type SignatureAlgorithmId = 'ed25519' | 'ecdsa-p256' | 'hmac-sha256';

export interface SignatureAlgorithmMeta {
  id: SignatureAlgorithmId;
  name: string;
  secure: boolean;
  securityNote: string;
  description: string;
  keyType: 'keypair' | 'shared-secret';
  keyPlaceholder?: string;
}

export interface SignatureKeyPair {
  privateKey: string;
  publicKey: string;
}

export const SIGNATURE_ALGORITHMS: readonly SignatureAlgorithmMeta[] = [
  {
    id: 'ed25519',
    name: 'Ed25519',
    secure: true,
    securityNote: '推荐使用：基于 Edwards 曲线的现代签名算法，约 128 位安全强度，签名固定 64 字节，签名过程确定性强，广泛用于 SSH、TLS 与区块链等场景。',
    description: 'Ed25519 签名算法（RFC 8032），使用 32 字节私钥种子与 32 字节公钥。',
    keyType: 'keypair',
  },
  {
    id: 'ecdsa-p256',
    name: 'ECDSA P-256（SHA-256）',
    secure: true,
    securityNote: '推荐使用：NIST P-256 曲线配合 SHA-256，约 128 位安全强度；实现使用确定性 nonce（RFC 6979）降低随机数复用风险。',
    description: '椭圆曲线数字签名算法，私钥 32 字节，公钥为 65 字节未压缩 SEC1 点，签名为 64 字节紧凑格式。',
    keyType: 'keypair',
  },
  {
    id: 'hmac-sha256',
    name: 'HMAC-SHA256（共享密钥）',
    secure: false,
    securityNote: '不安全（作为数字签名）：HMAC 使用共享密钥，任何持有密钥的人都能生成同样的签名，无法证明“是谁”签的名，也不具备不可否认性。它适合作为消息认证码（MAC），不能替代非对称数字签名。',
    description: '基于 SHA-256 的带密钥哈希消息认证码，签名与验签使用同一个共享密钥。',
    keyType: 'shared-secret',
    keyPlaceholder: '请输入共享密钥',
  },
];

export function getSignatureAlgorithm(algorithmId: string): SignatureAlgorithmMeta {
  const algorithm = SIGNATURE_ALGORITHMS.find((item) => item.id === algorithmId);

  if (!algorithm) {
    throw new CryptoError(`未知的签名算法：${algorithmId}`);
  }

  return algorithm;
}

function decodeFixedBase64(value: string, length: number, label: string): Uint8Array {
  const bytes = base64Decode(value.trim());

  if (bytes.length !== length) {
    throw new CryptoError(`${label}必须是 ${length} 字节的 Base64 编码`);
  }

  return bytes;
}

export function generateSignatureKeyPair(algorithmId: string): SignatureKeyPair {
  const algorithm = getSignatureAlgorithm(algorithmId);

  switch (algorithm.id) {
    case 'ed25519': {
      const { secretKey, publicKey } = ed25519.keygen();
      return {
        privateKey: base64Encode(secretKey),
        publicKey: base64Encode(publicKey),
      };
    }
    case 'ecdsa-p256': {
      const { secretKey } = p256.keygen();
      const publicKey = p256.getPublicKey(secretKey, false);
      return {
        privateKey: base64Encode(secretKey),
        publicKey: base64Encode(publicKey),
      };
    }
    case 'hmac-sha256': {
      const secret = base64Encode(randomBytes(32));
      return { privateKey: secret, publicKey: secret };
    }
  }
}

export function signMessage(algorithmId: string, privateKey: string, message: string): string {
  const algorithm = getSignatureAlgorithm(algorithmId);

  if (privateKey.length === 0) {
    throw new CryptoError('请输入私钥或共享密钥');
  }

  const messageBytes = utf8ToBytes(message);

  try {
    switch (algorithm.id) {
      case 'ed25519': {
        const secretKey = decodeFixedBase64(privateKey, 32, 'Ed25519 私钥');
        return base64Encode(ed25519.sign(messageBytes, secretKey));
      }
      case 'ecdsa-p256': {
        const secretKey = decodeFixedBase64(privateKey, 32, 'P-256 私钥');
        return base64Encode(p256.sign(messageBytes, secretKey));
      }
      case 'hmac-sha256': {
        return base64Encode(hmac(sha256, utf8ToBytes(privateKey), messageBytes));
      }
    }
  } catch (error) {
    if (error instanceof CryptoError) {
      throw error;
    }

    throw new CryptoError('签名失败：密钥格式无效');
  }
}

export function verifyMessage(
  algorithmId: string,
  publicKey: string,
  message: string,
  signature: string,
): boolean {
  const algorithm = getSignatureAlgorithm(algorithmId);

  if (publicKey.length === 0) {
    throw new CryptoError('请输入公钥或共享密钥');
  }

  if (signature.trim().length === 0) {
    throw new CryptoError('请输入签名');
  }

  const messageBytes = utf8ToBytes(message);

  try {
    switch (algorithm.id) {
      case 'ed25519': {
        const key = decodeFixedBase64(publicKey, 32, 'Ed25519 公钥');
        const sig = decodeFixedBase64(signature, 64, 'Ed25519 签名');
        return ed25519.verify(sig, messageBytes, key);
      }
      case 'ecdsa-p256': {
        const key = decodeFixedBase64(publicKey, 65, 'P-256 公钥');
        const sig = decodeFixedBase64(signature, 64, 'ECDSA 签名');
        return p256.verify(sig, messageBytes, key);
      }
      case 'hmac-sha256': {
        const provided = base64Decode(signature.trim());
        const expected = hmac(sha256, utf8ToBytes(publicKey), messageBytes);
        return constantTimeEqual(provided, expected);
      }
    }
  } catch (error) {
    if (error instanceof CryptoError) {
      throw error;
    }

    return false;
  }
}
