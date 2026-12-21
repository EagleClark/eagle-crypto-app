import { sm2 } from 'sm-crypto';
import { randomBytes } from '@noble/hashes/utils.js';
import {
  base64Decode,
  concatBytes,
  hexDecode,
  hexEncode,
} from './bytes';
import { CryptoError } from './errors';
import {
  decryptEcdhPayload,
  encryptEcdhPayload,
  generateEcdhKeyPair,
} from '../ecdh';
import {
  derToPem,
  normalizeEncryptionKey,
} from './keyFormats';
import type { AlgorithmMeta } from './types';

export const ASYMMETRIC_ALGORITHMS: readonly AlgorithmMeta[] = [
  {
    id: 'rsa-oaep-sha256',
    name: 'RSA-OAEP（SHA-256，3072 位）',
    category: 'asymmetric',
    secure: true,
    securityNote: '推荐使用：RSA-OAEP 配合 SHA-256 与 3072 位密钥，并使用 RSA-OAEP 封装随机 AES-256-GCM 密钥的混合加密来保护任意长度数据。加密使用公钥或 X.509 证书，解密使用对应私钥。',
    description: '非对称加密算法。公钥或证书加密、私钥解密；支持 PKCS#8 私钥、SPKI 公钥以及 X.509 证书（PEM/Base64 DER）。',
    keyRequired: true,
    keyPlaceholder: 'RSA 公钥或 X.509 证书（PEM）',
    textMode: true,
    fileMode: true,
  },
  {
    id: 'sm2',
    name: 'SM2（国密）',
    category: 'asymmetric',
    secure: true,
    securityNote: '推荐使用：中国国家密码标准 SM2（GM/T 0003），约 128 位安全强度。使用 SM2 封装随机 AES-256-GCM 密钥的混合加密，支持公钥或 SM2 X.509 证书加密、私钥解密。',
    description: '国密 SM2 公钥加密算法，配合 AES-256-GCM 进行混合加密。支持十六进制密钥、PKCS#8 私钥、SPKI 公钥与 X.509 证书（PEM）。',
    keyRequired: true,
    keyPlaceholder: 'SM2 公钥（十六进制）或 SM2 证书（PEM）',
    textMode: true,
    fileMode: true,
  },
  {
    id: 'ecdh-p256',
    name: 'ECDH P-256（混合加密）',
    category: 'asymmetric',
    secure: true,
    securityNote: '推荐使用：ECDH P-256 密钥协商配合 AES-256-GCM 的混合加密；每次加密使用临时 ECDH 密钥对，数据由 AES-256-GCM 认证保护。请确认接收方公钥来源可信，并妥善保管私钥。',
    description: '椭圆曲线 Diffie-Hellman 混合加密。使用接收方公钥或 X.509 证书加密，接收方使用私钥解密；支持 PKCS#8 / SEC1 私钥、未压缩公钥与证书。',
    keyRequired: true,
    keyPlaceholder: 'ECDH P-256 公钥或 X.509 证书（PEM）',
    textMode: true,
    fileMode: true,
  },
  {
    id: 'ecdh-p384',
    name: 'ECDH P-384（混合加密）',
    category: 'asymmetric',
    secure: true,
    securityNote: '推荐使用：ECDH P-384 密钥协商配合 AES-256-GCM 的混合加密；每次加密使用临时 ECDH 密钥对，数据由 AES-256-GCM 认证保护。请确认接收方公钥来源可信，并妥善保管私钥。',
    description: '椭圆曲线 Diffie-Hellman 混合加密（P-384）。使用接收方公钥或 X.509 证书加密，接收方使用私钥解密；支持 PKCS#8 / SEC1 私钥、未压缩公钥与证书。',
    keyRequired: true,
    keyPlaceholder: 'ECDH P-384 公钥或 X.509 证书（PEM）',
    textMode: true,
    fileMode: true,
  },
  {
    id: 'ecdh-secp256k1',
    name: 'ECDH secp256k1（混合加密）',
    category: 'asymmetric',
    secure: true,
    securityNote: '推荐使用：ECDH secp256k1 密钥协商配合 AES-256-GCM 的混合加密；每次加密使用临时 ECDH 密钥对，数据由 AES-256-GCM 认证保护。请确认接收方公钥来源可信，并妥善保管私钥。',
    description: '椭圆曲线 Diffie-Hellman 混合加密（secp256k1）。使用接收方公钥或 X.509 证书加密，接收方使用私钥解密；支持 PKCS#8 / SEC1 私钥、未压缩公钥与证书。',
    keyRequired: true,
    keyPlaceholder: 'ECDH secp256k1 公钥或 X.509 证书（PEM）',
    textMode: true,
    fileMode: true,
  },
];

const ASYMMETRIC_ALGORITHM_IDS = new Set(ASYMMETRIC_ALGORITHMS.map((algorithm) => algorithm.id));

export function isAsymmetricEncryptionAlgorithm(algorithmId: string): boolean {
  return ASYMMETRIC_ALGORITHM_IDS.has(algorithmId);
}

export function getAsymmetricAlgorithm(algorithmId: string): AlgorithmMeta {
  if (!isAsymmetricEncryptionAlgorithm(algorithmId)) {
    throw new CryptoError(`未知的非对称算法：${algorithmId}`);
  }

  return ASYMMETRIC_ALGORITHMS.find((algorithm) => algorithm.id === algorithmId)!;
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;

  if (!subtle) {
    throw new CryptoError('当前环境不支持 WebCrypto（RSA），无法执行 RSA 操作');
  }

  return subtle;
}

function decryptError(): CryptoError {
  return new CryptoError('解密失败：私钥错误或密文已被篡改');
}

function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(bytes);
}

async function hybridEncrypt(
  plain: Uint8Array,
  wrapKey: (aesKey: Uint8Array) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const subtle = getSubtle();
  const aesKeyBytes = randomBytes(32);
  const nonce = randomBytes(12);
  const aesKey = await subtle.importKey('raw', toBufferSource(aesKeyBytes), 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(await subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    aesKey,
    toBufferSource(plain),
  ));
  const wrappedKey = await wrapKey(aesKeyBytes);

  if (wrappedKey.length === 0 || wrappedKey.length > 0xffff) {
    throw new CryptoError('封装后的密钥长度无效');
  }

  return concatBytes(
    new Uint8Array([(wrappedKey.length >> 8) & 0xff, wrappedKey.length & 0xff]),
    wrappedKey,
    nonce,
    ciphertext,
  );
}

async function hybridDecrypt(
  payload: Uint8Array,
  unwrapKey: (wrappedKey: Uint8Array) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const subtle = getSubtle();

  if (payload.length < 2 + 12 + 16) {
    throw new CryptoError('密文长度不足或已损坏');
  }

  const wrappedKeyLength = (payload[0] << 8) | payload[1];
  const headerLength = 2 + wrappedKeyLength;

  if (wrappedKeyLength === 0 || payload.length < headerLength + 12 + 16) {
    throw new CryptoError('密文长度不足或已损坏');
  }

  const wrappedKey = payload.slice(2, headerLength);
  const nonce = payload.slice(headerLength, headerLength + 12);
  const ciphertext = payload.slice(headerLength + 12);

  try {
    const aesKeyBytes = await unwrapKey(wrappedKey);

    if (aesKeyBytes.length !== 32) {
      throw decryptError();
    }

    const aesKey = await subtle.importKey('raw', toBufferSource(aesKeyBytes), 'AES-GCM', false, ['decrypt']);
    return new Uint8Array(await subtle.decrypt(
      { name: 'AES-GCM', iv: nonce },
      aesKey,
      toBufferSource(ciphertext),
    ));
  } catch (error) {
    if (error instanceof CryptoError) {
      throw error;
    }

    throw decryptError();
  }
}

async function wrapRsaOaep(publicKeyBase64Der: string, aesKey: Uint8Array): Promise<Uint8Array> {
  const subtle = getSubtle();
  let publicKey: CryptoKey;

  try {
    publicKey = await subtle.importKey(
      'spki',
      toBufferSource(base64Decode(publicKeyBase64Der)),
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['encrypt'],
    );
  } catch {
    throw new CryptoError('无效的 RSA 公钥或证书公钥');
  }

  try {
    return new Uint8Array(await subtle.encrypt({ name: 'RSA-OAEP' }, publicKey, toBufferSource(aesKey)));
  } catch {
    throw new CryptoError('RSA-OAEP 加密失败');
  }
}

async function unwrapRsaOaep(privateKeyBase64Der: string, wrappedKey: Uint8Array): Promise<Uint8Array> {
  const subtle = getSubtle();
  let privateKey: CryptoKey;

  try {
    privateKey = await subtle.importKey(
      'pkcs8',
      toBufferSource(base64Decode(privateKeyBase64Der)),
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['decrypt'],
    );
  } catch {
    throw new CryptoError('无效的 RSA 私钥');
  }

  try {
    return new Uint8Array(await subtle.decrypt({ name: 'RSA-OAEP' }, privateKey, toBufferSource(wrappedKey)));
  } catch {
    throw decryptError();
  }
}

function wrapSm2(publicKeyHex: string, aesKey: Uint8Array): Uint8Array {
  try {
    const ciphertextHex = sm2.doEncrypt(Array.from(aesKey), publicKeyHex, 1);
    const normalized = ciphertextHex.startsWith('04') ? ciphertextHex : `04${ciphertextHex}`;
    return hexDecode(normalized);
  } catch {
    throw new CryptoError('SM2 加密失败');
  }
}

function unwrapSm2(privateKeyHex: string, wrappedKey: Uint8Array): Uint8Array {
  const ciphertextHex = hexEncode(wrappedKey);
  const withoutPrefix = ciphertextHex.startsWith('04') ? ciphertextHex.slice(2) : ciphertextHex;

  try {
    const result = sm2.doDecrypt(withoutPrefix, privateKeyHex, 1, { output: 'array' }) as unknown;
    const bytes = Array.isArray(result) ? new Uint8Array(result) : new Uint8Array();

    if (bytes.length !== 32) {
      throw decryptError();
    }

    return bytes;
  } catch (error) {
    if (error instanceof CryptoError) {
      throw error;
    }

    throw decryptError();
  }
}

export async function encryptAsymmetricPayload(
  algorithmId: string,
  plain: Uint8Array,
  publicKeyOrCertificate: string,
): Promise<Uint8Array> {
  const key = normalizeEncryptionKey(algorithmId, 'public', publicKeyOrCertificate);

  if (algorithmId === 'rsa-oaep-sha256') {
    return hybridEncrypt(plain, (aesKey) => wrapRsaOaep(key, aesKey));
  }

  if (algorithmId === 'sm2') {
    return hybridEncrypt(plain, async (aesKey) => wrapSm2(key, aesKey));
  }

  if (algorithmId.startsWith('ecdh-')) {
    return encryptEcdhPayload(algorithmId, plain, key);
  }

  throw new CryptoError(`未知的非对称算法：${algorithmId}`);
}

export async function decryptAsymmetricPayload(
  algorithmId: string,
  payload: Uint8Array,
  privateKey: string,
): Promise<Uint8Array> {
  const key = normalizeEncryptionKey(algorithmId, 'private', privateKey);

  if (algorithmId === 'rsa-oaep-sha256') {
    return hybridDecrypt(payload, (wrappedKey) => unwrapRsaOaep(key, wrappedKey));
  }

  if (algorithmId === 'sm2') {
    return hybridDecrypt(payload, async (wrappedKey) => unwrapSm2(key, wrappedKey));
  }

  if (algorithmId.startsWith('ecdh-')) {
    return decryptEcdhPayload(algorithmId, payload, key);
  }

  throw new CryptoError(`未知的非对称算法：${algorithmId}`);
}

export async function generateAsymmetricKeyPair(
  algorithmId: string,
): Promise<{ publicKey: string; privateKey: string }> {
  if (algorithmId === 'rsa-oaep-sha256') {
    const subtle = getSubtle();
    const keyPair = await subtle.generateKey(
      {
        name: 'RSA-OAEP',
        modulusLength: 3072,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['encrypt', 'decrypt'],
    ) as CryptoKeyPair;
    const publicDer = new Uint8Array(await subtle.exportKey('spki', keyPair.publicKey));
    const privateDer = new Uint8Array(await subtle.exportKey('pkcs8', keyPair.privateKey));

    return {
      publicKey: derToPem('PUBLIC KEY', publicDer),
      privateKey: derToPem('PRIVATE KEY', privateDer),
    };
  }

  if (algorithmId === 'sm2') {
    const keyPair = sm2.generateKeyPairHex();
    return {
      publicKey: keyPair.publicKey.toLowerCase(),
      privateKey: keyPair.privateKey.toLowerCase(),
    };
  }

  if (algorithmId.startsWith('ecdh-')) {
    return generateEcdhKeyPair(algorithmId);
  }

  throw new CryptoError(`算法 ${algorithmId} 不支持生成非对称密钥对`);
}
