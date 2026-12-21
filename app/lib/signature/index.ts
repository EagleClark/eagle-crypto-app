import { ed25519 } from '@noble/curves/ed25519.js';
import { p256, p384 } from '@noble/curves/nist.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { sm2 } from 'sm-crypto';
import {
  base64Decode,
  base64Encode,
  constantTimeEqual,
  hexDecode,
  hexEncode,
  utf8ToBytes,
} from '../crypto/bytes';
import { CryptoError } from '../crypto/errors';
import {
  derToPem,
  normalizeSignatureKey,
} from '../crypto/keyFormats';

export type SignatureAlgorithmId =
  | 'ed25519'
  | 'ecdsa-p256'
  | 'ecdsa-p384'
  | 'ecdsa-secp256k1'
  | 'rsa-pss-sha256'
  | 'sm2'
  | 'hmac-sha256';

export interface SignatureAlgorithmMeta {
  id: SignatureAlgorithmId;
  name: string;
  secure: boolean;
  securityNote: string;
  description: string;
  keyType: 'keypair' | 'shared-secret';
  keyPlaceholder?: string;
  privateKeyPlaceholder?: string;
  publicKeyPlaceholder?: string;
}

export interface SignatureKeyPair {
  privateKey: string;
  publicKey: string;
}

const SM2_USER_ID = '1234567812345678';

export const SIGNATURE_ALGORITHMS: readonly SignatureAlgorithmMeta[] = [
  {
    id: 'ed25519',
    name: 'Ed25519',
    secure: true,
    securityNote: '推荐使用：基于 Edwards 曲线的现代签名算法，约 128 位安全强度，签名固定 64 字节，签名过程确定性强，广泛用于 SSH、TLS 与区块链等场景。',
    description: 'Ed25519 签名算法（RFC 8032），使用 32 字节私钥种子与 32 字节公钥。',
    keyType: 'keypair',
    privateKeyPlaceholder: 'Base64 编码的 32 字节私钥种子，或 PKCS#8 PEM',
    publicKeyPlaceholder: 'Base64 公钥、PUBLIC KEY PEM 或 X.509 证书（PEM）',
  },
  {
    id: 'ecdsa-p256',
    name: 'ECDSA P-256（SHA-256）',
    secure: true,
    securityNote: '推荐使用：NIST P-256 曲线配合 SHA-256，约 128 位安全强度；实现使用确定性 nonce（RFC 6979）降低随机数复用风险。',
    description: '椭圆曲线数字签名算法，私钥 32 字节，公钥为 65 字节未压缩 SEC1 点，签名为 64 字节紧凑格式。',
    keyType: 'keypair',
    privateKeyPlaceholder: 'Base64 编码的 32 字节私钥，或 PKCS#8 / SEC1 PEM',
    publicKeyPlaceholder: 'Base64 未压缩公钥、PUBLIC KEY PEM 或 X.509 证书（PEM）',
  },
  {
    id: 'ecdsa-p384',
    name: 'ECDSA P-384（SHA-384）',
    secure: true,
    securityNote: '推荐使用：NIST P-384 曲线配合 SHA-384，约 192 位安全强度，适用于需要更高安全余量的场景。',
    description: '椭圆曲线数字签名算法，私钥 48 字节，公钥为 97 字节未压缩 SEC1 点，签名为 96 字节紧凑格式。',
    keyType: 'keypair',
    privateKeyPlaceholder: 'Base64 编码的 48 字节私钥，或 PKCS#8 / SEC1 PEM',
    publicKeyPlaceholder: 'Base64 未压缩公钥、PUBLIC KEY PEM 或 X.509 证书（PEM）',
  },
  {
    id: 'ecdsa-secp256k1',
    name: 'ECDSA secp256k1（SHA-256）',
    secure: true,
    securityNote: '推荐使用：secp256k1 曲线配合 SHA-256，约 128 位安全强度，广泛用于区块链与部分 TLS 场景。',
    description: 'Koblitz 曲线 secp256k1 上的 ECDSA 签名，私钥 32 字节，公钥为 65 字节未压缩 SEC1 点。',
    keyType: 'keypair',
    privateKeyPlaceholder: 'Base64 编码的 32 字节私钥，或 PKCS#8 / SEC1 PEM',
    publicKeyPlaceholder: 'Base64 未压缩公钥、PUBLIC KEY PEM 或 X.509 证书（PEM）',
  },
  {
    id: 'rsa-pss-sha256',
    name: 'RSA-PSS（SHA-256，3072 位）',
    secure: true,
    securityNote: '推荐使用：RSASSA-PSS 的概率签名填充配合 SHA-256 与 3072 位 RSA 密钥，约 128 位安全强度，优于传统 PKCS#1 v1.5 签名。',
    description: 'RSA-PSS 数字签名，生成 3072 位密钥对，私钥为 PKCS#8 PEM，公钥为 SPKI PEM，也可使用 X.509 证书验签。',
    keyType: 'keypair',
    privateKeyPlaceholder: 'PKCS#8 私钥（PRIVATE KEY PEM 或 Base64 DER）',
    publicKeyPlaceholder: 'SPKI 公钥（PUBLIC KEY PEM 或 Base64 DER）或 X.509 证书（PEM）',
  },
  {
    id: 'sm2',
    name: 'SM2（国密）',
    secure: true,
    securityNote: '推荐使用：中国国家密码标准 SM2 数字签名（SM2DSA，配合 SM3），约 128 位安全强度；默认签名用户标识为 1234567812345678。',
    description: '国密 SM2 签名算法，私钥为 64 位十六进制，公钥为 130 位十六进制（04 开头），签名为 64 字节。',
    keyType: 'keypair',
    privateKeyPlaceholder: '64 位十六进制私钥，或 PKCS#8 / SEC1 PEM',
    publicKeyPlaceholder: '130 位十六进制公钥，或 SM2 X.509 证书（PEM）',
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

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;

  if (!subtle) {
    throw new CryptoError('当前环境不支持 WebCrypto（RSA），无法执行 RSA 操作');
  }

  return subtle;
}

function decodeFixedBase64(value: string, length: number, label: string): Uint8Array {
  const bytes = base64Decode(value.trim());

  if (bytes.length !== length) {
    throw new CryptoError(`${label}必须是 ${length} 字节的 Base64 编码`);
  }

  return bytes;
}

function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(bytes);
}

function generateSyncKeyPair(algorithmId: SignatureAlgorithmMeta['id']): SignatureKeyPair {
  switch (algorithmId) {
    case 'ed25519': {
      const { secretKey, publicKey } = ed25519.keygen();
      return {
        privateKey: base64Encode(secretKey),
        publicKey: base64Encode(publicKey),
      };
    }
    case 'ecdsa-p256': {
      const { secretKey } = p256.keygen();
      return {
        privateKey: base64Encode(secretKey),
        publicKey: base64Encode(p256.getPublicKey(secretKey, false)),
      };
    }
    case 'ecdsa-p384': {
      const { secretKey } = p384.keygen();
      return {
        privateKey: base64Encode(secretKey),
        publicKey: base64Encode(p384.getPublicKey(secretKey, false)),
      };
    }
    case 'ecdsa-secp256k1': {
      const { secretKey } = secp256k1.keygen();
      return {
        privateKey: base64Encode(secretKey),
        publicKey: base64Encode(secp256k1.getPublicKey(secretKey, false)),
      };
    }
    case 'sm2': {
      const keyPair = sm2.generateKeyPairHex();
      const publicKey = keyPair.publicKey.length === 128 ? `04${keyPair.publicKey}` : keyPair.publicKey;
      return {
        privateKey: keyPair.privateKey.toLowerCase().padStart(64, '0'),
        publicKey: publicKey.toLowerCase(),
      };
    }
    case 'hmac-sha256': {
      const secret = base64Encode(randomBytes(32));
      return { privateKey: secret, publicKey: secret };
    }
    default:
      throw new CryptoError('RSA 密钥生成请使用异步接口');
  }
}

export function generateSignatureKeyPair(algorithmId: string): SignatureKeyPair {
  const algorithm = getSignatureAlgorithm(algorithmId);

  if (algorithm.id === 'rsa-pss-sha256') {
    throw new CryptoError('RSA 密钥生成是异步操作，请使用 generateSignatureKeyPairAsync');
  }

  return generateSyncKeyPair(algorithm.id);
}

export async function generateSignatureKeyPairAsync(algorithmId: string): Promise<SignatureKeyPair> {
  const algorithm = getSignatureAlgorithm(algorithmId);

  if (algorithm.id === 'rsa-pss-sha256') {
    const subtle = getSubtle();
    const keyPair = await subtle.generateKey(
      {
        name: 'RSA-PSS',
        modulusLength: 3072,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    ) as CryptoKeyPair;
    const privateDer = new Uint8Array(await subtle.exportKey('pkcs8', keyPair.privateKey));
    const publicDer = new Uint8Array(await subtle.exportKey('spki', keyPair.publicKey));

    return {
      privateKey: derToPem('PRIVATE KEY', privateDer),
      publicKey: derToPem('PUBLIC KEY', publicDer),
    };
  }

  return generateSyncKeyPair(algorithm.id);
}

function signCanonical(algorithmId: SignatureAlgorithmMeta['id'], privateKey: string, message: string): string {
  const messageBytes = utf8ToBytes(message);

  switch (algorithmId) {
    case 'ed25519': {
      const secretKey = decodeFixedBase64(privateKey, 32, 'Ed25519 私钥');
      return base64Encode(ed25519.sign(messageBytes, secretKey));
    }
    case 'ecdsa-p256': {
      const secretKey = decodeFixedBase64(privateKey, 32, 'P-256 私钥');
      return base64Encode(p256.sign(messageBytes, secretKey, { lowS: true, prehash: true }));
    }
    case 'ecdsa-p384': {
      const secretKey = decodeFixedBase64(privateKey, 48, 'P-384 私钥');
      return base64Encode(p384.sign(messageBytes, secretKey, { lowS: true, prehash: true }));
    }
    case 'ecdsa-secp256k1': {
      const secretKey = decodeFixedBase64(privateKey, 32, 'secp256k1 私钥');
      return base64Encode(secp256k1.sign(messageBytes, secretKey, { lowS: true, prehash: true }));
    }
    case 'sm2': {
      const signatureHex = sm2.doSignature(Array.from(messageBytes), privateKey, {
        hash: true,
        der: false,
        userId: SM2_USER_ID,
      });
      return base64Encode(hexDecode(signatureHex));
    }
    case 'hmac-sha256': {
      return base64Encode(hmac(sha256, utf8ToBytes(privateKey), messageBytes));
    }
    default:
      throw new CryptoError('RSA 签名是异步操作，请使用 signMessageAsync');
  }
}

function verifyCanonical(
  algorithmId: SignatureAlgorithmMeta['id'],
  publicKey: string,
  message: string,
  signature: string,
): boolean {
  const messageBytes = utf8ToBytes(message);
  const signatureText = signature.trim();

  switch (algorithmId) {
    case 'ed25519': {
      const key = decodeFixedBase64(publicKey, 32, 'Ed25519 公钥');
      const sig = decodeFixedBase64(signatureText, 64, 'Ed25519 签名');
      return ed25519.verify(sig, messageBytes, key);
    }
    case 'ecdsa-p256': {
      const key = decodeFixedBase64(publicKey, 65, 'P-256 公钥');
      const sig = decodeFixedBase64(signatureText, 64, 'ECDSA 签名');
      return p256.verify(sig, messageBytes, key, { lowS: true, prehash: true });
    }
    case 'ecdsa-p384': {
      const key = decodeFixedBase64(publicKey, 97, 'P-384 公钥');
      const sig = decodeFixedBase64(signatureText, 96, 'ECDSA 签名');
      return p384.verify(sig, messageBytes, key, { lowS: true, prehash: true });
    }
    case 'ecdsa-secp256k1': {
      const key = decodeFixedBase64(publicKey, 65, 'secp256k1 公钥');
      const sig = decodeFixedBase64(signatureText, 64, 'ECDSA 签名');
      return secp256k1.verify(sig, messageBytes, key, { lowS: true, prehash: true });
    }
    case 'sm2': {
      const signatureHex = hexEncode(base64Decode(signatureText));
      return sm2.doVerifySignature(Array.from(messageBytes), signatureHex, publicKey, {
        hash: true,
        der: false,
        userId: SM2_USER_ID,
      });
    }
    case 'hmac-sha256': {
      const provided = base64Decode(signatureText);
      const expected = hmac(sha256, utf8ToBytes(publicKey), messageBytes);
      return constantTimeEqual(provided, expected);
    }
    default:
      throw new CryptoError('RSA 验签是异步操作，请使用 verifyMessageAsync');
  }
}

export function signMessage(algorithmId: string, privateKey: string, message: string): string {
  const algorithm = getSignatureAlgorithm(algorithmId);

  if (privateKey.length === 0) {
    throw new CryptoError('请输入私钥或共享密钥');
  }

  if (algorithm.id === 'rsa-pss-sha256') {
    throw new CryptoError('RSA 签名是异步操作，请使用 signMessageAsync');
  }

  const normalizedKey = normalizeSignatureKey(algorithm.id, 'private', privateKey);

  try {
    return signCanonical(algorithm.id, normalizedKey, message);
  } catch (error) {
    if (error instanceof CryptoError) {
      throw error;
    }

    throw new CryptoError('签名失败：密钥格式无效');
  }
}

async function rsaSignCanonical(privateKeyDerBase64: string, message: string): Promise<string> {
  const subtle = getSubtle();
  let privateKey: CryptoKey;

  try {
    privateKey = await subtle.importKey(
      'pkcs8',
      toBufferSource(base64Decode(privateKeyDerBase64)),
      { name: 'RSA-PSS', hash: 'SHA-256' },
      false,
      ['sign'],
    );
  } catch {
    throw new CryptoError('无效的 RSA 私钥');
  }

  try {
    const signature = await subtle.sign(
      { name: 'RSA-PSS', saltLength: 32 },
      privateKey,
      toBufferSource(utf8ToBytes(message)),
    );
    return base64Encode(new Uint8Array(signature));
  } catch {
    throw new CryptoError('RSA-PSS 签名失败');
  }
}

async function rsaVerifyCanonical(
  publicKeyDerBase64: string,
  message: string,
  signature: string,
): Promise<boolean> {
  const subtle = getSubtle();
  let publicKey: CryptoKey;

  try {
    publicKey = await subtle.importKey(
      'spki',
      toBufferSource(base64Decode(publicKeyDerBase64)),
      { name: 'RSA-PSS', hash: 'SHA-256' },
      false,
      ['verify'],
    );
  } catch {
    throw new CryptoError('无效的 RSA 公钥或证书公钥');
  }

  try {
    const signatureBytes = base64Decode(signature.trim());
    return await subtle.verify(
      { name: 'RSA-PSS', saltLength: 32 },
      publicKey,
      toBufferSource(signatureBytes),
      toBufferSource(utf8ToBytes(message)),
    );
  } catch {
    return false;
  }
}

export async function signMessageAsync(
  algorithmId: string,
  privateKey: string,
  message: string,
): Promise<string> {
  const algorithm = getSignatureAlgorithm(algorithmId);

  if (privateKey.length === 0) {
    throw new CryptoError('请输入私钥或共享密钥');
  }

  const normalizedKey = normalizeSignatureKey(algorithm.id, 'private', privateKey);

  if (algorithm.id === 'rsa-pss-sha256') {
    return rsaSignCanonical(normalizedKey, message);
  }

  return signMessage(algorithmId, normalizedKey, message);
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

  if (algorithm.id === 'rsa-pss-sha256') {
    throw new CryptoError('RSA 验签是异步操作，请使用 verifyMessageAsync');
  }

  const normalizedKey = normalizeSignatureKey(algorithm.id, 'public', publicKey);

  try {
    return verifyCanonical(algorithm.id, normalizedKey, message, signature);
  } catch (error) {
    if (error instanceof CryptoError) {
      throw error;
    }

    return false;
  }
}

export async function verifyMessageAsync(
  algorithmId: string,
  publicKey: string,
  message: string,
  signature: string,
): Promise<boolean> {
  const algorithm = getSignatureAlgorithm(algorithmId);

  if (publicKey.length === 0) {
    throw new CryptoError('请输入公钥或共享密钥');
  }

  if (signature.trim().length === 0) {
    throw new CryptoError('请输入签名');
  }

  const normalizedKey = normalizeSignatureKey(algorithm.id, 'public', publicKey);

  if (algorithm.id === 'rsa-pss-sha256') {
    return rsaVerifyCanonical(normalizedKey, message, signature);
  }

  return verifyMessage(algorithmId, normalizedKey, message, signature);
}
