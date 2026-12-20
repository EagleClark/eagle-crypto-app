import { cbc, ecb, gcm } from '@noble/ciphers/aes.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { concatBytes, constantTimeEqual, utf8ToBytes } from '../bytes';
import { desDecryptBlock, desEncryptBlock, tripleDesDecryptBlock, tripleDesEncryptBlock } from '../des';
import { CryptoError } from '../errors';
import { deriveKey, INSECURE_KDF_ITERATIONS } from '../kdf';
import type { CipherAlgorithm } from '../types';
import { padPkcs7, unpadPkcs7 } from './helpers';

const SALT_LENGTH = 16;
const AES_GCM_NONCE_LENGTH = 12;
const XCHACHA_NONCE_LENGTH = 24;
const GCM_TAG_LENGTH = 16;
const HMAC_SHA256_LENGTH = 32;
const LEGACY_CHUNK_SIZE = 512;
const LEGACY_CIPHER_CHUNK_SIZE = 528;

function ensurePassword(key: string) {
  if (key.length === 0) {
    throw new CryptoError('请输入密钥');
  }
}

function decryptWithGuard<T>(action: () => T, message = '解密失败：密码错误或密文已损坏'): T {
  try {
    return action();
  } catch (error) {
    if (error instanceof CryptoError) {
      throw error;
    }

    throw new CryptoError(message);
  }
}

/** AES-256-GCM：带认证的现代加密算法，推荐用于真实数据。 */
export const aes256Gcm: CipherAlgorithm = {
  id: 'aes-256-gcm',
  name: 'AES-256-GCM',
  category: 'aead',
  secure: true,
  securityNote: '推荐使用：AEAD 认证加密，可检测密文篡改；使用 PBKDF2-HMAC-SHA512（210,000 次）派生密钥，每次加密生成随机盐和 nonce。',
  description: 'AES-256 的 Galois/Counter 模式，TLS 等现代协议广泛采用的认证加密算法。',
  keyRequired: true,
  keyPlaceholder: '请输入口令（用于派生 256 位密钥）',
  textMode: true,
  fileMode: true,
  encryptBytes(plain, key) {
    ensurePassword(key);
    const salt = randomBytes(SALT_LENGTH);
    const nonce = randomBytes(AES_GCM_NONCE_LENGTH);
    const derivedKey = deriveKey(key, salt, 32);
    const ciphertext = gcm(derivedKey, nonce).encrypt(plain);

    return concatBytes(salt, nonce, ciphertext);
  },
  decryptBytes(cipher, key) {
    ensurePassword(key);

    const headerLength = SALT_LENGTH + AES_GCM_NONCE_LENGTH;

    if (cipher.length < headerLength + GCM_TAG_LENGTH) {
      throw new CryptoError('密文长度不足或已损坏');
    }

    const salt = cipher.slice(0, SALT_LENGTH);
    const nonce = cipher.slice(SALT_LENGTH, headerLength);
    const ciphertext = cipher.slice(headerLength);

    return decryptWithGuard(
      () => gcm(deriveKey(key, salt, 32), nonce).decrypt(ciphertext),
      '解密失败：密码错误或密文已被篡改',
    );
  },
};

/** XChaCha20-Poly1305：带认证的现代加密算法，推荐用于真实数据。 */
export const xchacha20Poly1305: CipherAlgorithm = {
  id: 'xchacha20-poly1305',
  name: 'XChaCha20-Poly1305',
  category: 'aead',
  secure: true,
  securityNote: '推荐使用：AEAD 认证加密，可检测密文篡改；使用 PBKDF2-HMAC-SHA512（210,000 次）派生密钥，24 字节随机 nonce 降低随机数复用风险。',
  description: 'ChaCha20 的扩展 nonce 变体配合 Poly1305 认证标签，在缺少 AES 硬件加速的设备上性能优秀。',
  keyRequired: true,
  keyPlaceholder: '请输入口令（用于派生 256 位密钥）',
  textMode: true,
  fileMode: true,
  encryptBytes(plain, key) {
    ensurePassword(key);
    const salt = randomBytes(SALT_LENGTH);
    const nonce = randomBytes(XCHACHA_NONCE_LENGTH);
    const derivedKey = deriveKey(key, salt, 32);
    const ciphertext = xchacha20poly1305(derivedKey, nonce).encrypt(plain);

    return concatBytes(salt, nonce, ciphertext);
  },
  decryptBytes(cipher, key) {
    ensurePassword(key);
    const headerLength = SALT_LENGTH + XCHACHA_NONCE_LENGTH;

    if (cipher.length < headerLength + GCM_TAG_LENGTH) {
      throw new CryptoError('密文长度不足或已损坏');
    }

    const salt = cipher.slice(0, SALT_LENGTH);
    const nonce = cipher.slice(SALT_LENGTH, headerLength);
    const ciphertext = cipher.slice(headerLength);

    return decryptWithGuard(
      () => xchacha20poly1305(deriveKey(key, salt, 32), nonce).decrypt(ciphertext),
      '解密失败：密码错误或密文已被篡改',
    );
  },
};

/** AES-256-CBC + HMAC-SHA256（Encrypt-then-MAC）：安全组合。 */
export const aes256CbcHmac: CipherAlgorithm = {
  id: 'aes-256-cbc-hmac',
  name: 'AES-256-CBC + HMAC-SHA256',
  category: 'aead',
  secure: true,
  securityNote: '推荐使用：采用 Encrypt-then-MAC（先加密再对密文计算 HMAC-SHA256），可检测密文篡改；PBKDF2-HMAC-SHA512（210,000 次）分别派生加密密钥与认证密钥。',
  description: '在 AES-256-CBC 基础上增加独立的 HMAC-SHA256 完整性校验，适用于需要 CBC 模式的兼容场景。',
  keyRequired: true,
  keyPlaceholder: '请输入口令（用于派生加密密钥与认证密钥）',
  textMode: true,
  fileMode: true,
  encryptBytes(plain, key) {
    ensurePassword(key);
    const salt = randomBytes(SALT_LENGTH);
    const iv = randomBytes(16);
    const derived = deriveKey(key, salt, 64);
    const encryptionKey = derived.slice(0, 32);
    const macKey = derived.slice(32, 64);
    const ciphertext = cbc(encryptionKey, iv).encrypt(plain);
    const body = concatBytes(salt, iv, ciphertext);
    const mac = hmac(sha256, macKey, body);

    return concatBytes(body, mac);
  },
  decryptBytes(cipher, key) {
    ensurePassword(key);
    const minimumLength = SALT_LENGTH + 16 + 16 + HMAC_SHA256_LENGTH;

    if (cipher.length < minimumLength) {
      throw new CryptoError('密文长度不足或已损坏');
    }

    const mac = cipher.slice(cipher.length - HMAC_SHA256_LENGTH);
    const body = cipher.slice(0, cipher.length - HMAC_SHA256_LENGTH);
    const salt = body.slice(0, SALT_LENGTH);
    const iv = body.slice(SALT_LENGTH, SALT_LENGTH + 16);
    const ciphertext = body.slice(SALT_LENGTH + 16);
    const derived = deriveKey(key, salt, 64);
    const expectedMac = hmac(sha256, derived.slice(32, 64), body);

    if (!constantTimeEqual(mac, expectedMac)) {
      throw new CryptoError('解密失败：密码错误或密文已被篡改');
    }

    return decryptWithGuard(() => cbc(derived.slice(0, 32), iv).decrypt(ciphertext));
  },
};

/** AES-256-CBC：仅用于教学演示，无完整性保护。 */
export const aes256Cbc: CipherAlgorithm = {
  id: 'aes-256-cbc',
  name: 'AES-256-CBC（无认证）',
  category: 'symmetric',
  secure: false,
  securityNote: '不安全：CBC 模式本身不提供完整性校验，密文可被篡改，错误提示还可能被利用进行填充预言攻击。保护真实数据请使用 AES-256-GCM 或 AES-256-CBC + HMAC。',
  description: '经典的分组密码链接模式，每个分组与前一个密文分组异或后再加密。',
  keyRequired: true,
  keyPlaceholder: '请输入口令',
  textMode: true,
  fileMode: true,
  encryptBytes(plain, key) {
    ensurePassword(key);
    const salt = randomBytes(SALT_LENGTH);
    const iv = randomBytes(16);
    const derivedKey = deriveKey(key, salt, 32);
    const ciphertext = cbc(derivedKey, iv).encrypt(plain);

    return concatBytes(salt, iv, ciphertext);
  },
  decryptBytes(cipher, key) {
    ensurePassword(key);
    const headerLength = SALT_LENGTH + 16;

    if (cipher.length < headerLength + 16) {
      throw new CryptoError('密文长度不足或已损坏');
    }

    const salt = cipher.slice(0, SALT_LENGTH);
    const iv = cipher.slice(SALT_LENGTH, headerLength);
    const ciphertext = cipher.slice(headerLength);

    return decryptWithGuard(() => cbc(deriveKey(key, salt, 32), iv).decrypt(ciphertext));
  },
};

/** AES-128-ECB：仅用于教学演示，会泄露明文结构。 */
export const aes128Ecb: CipherAlgorithm = {
  id: 'aes-128-ecb',
  name: 'AES-128-ECB',
  category: 'symmetric',
  secure: false,
  securityNote: '不安全：ECB 模式对每个相同明文分组产生相同密文分组，会直接泄露明文结构和重复模式（“ECB 企鹅”）。',
  description: '最简单的分组密码模式，各分组独立加密，不推荐在任何真实场景使用。',
  keyRequired: true,
  keyPlaceholder: '请输入口令',
  textMode: true,
  fileMode: true,
  encryptBytes(plain, key) {
    ensurePassword(key);
    const salt = randomBytes(SALT_LENGTH);
    const derivedKey = deriveKey(key, salt, 16, INSECURE_KDF_ITERATIONS);
    const ciphertext = ecb(derivedKey).encrypt(plain);

    return concatBytes(salt, ciphertext);
  },
  decryptBytes(cipher, key) {
    ensurePassword(key);

    if (cipher.length < SALT_LENGTH + 16) {
      throw new CryptoError('密文长度不足或已损坏');
    }

    const salt = cipher.slice(0, SALT_LENGTH);
    const ciphertext = cipher.slice(SALT_LENGTH);
    const derivedKey = deriveKey(key, salt, 16, INSECURE_KDF_ITERATIONS);

    return decryptWithGuard(() => ecb(derivedKey).decrypt(ciphertext));
  },
};

function blockCbcEncrypt(
  plain: Uint8Array,
  key: Uint8Array,
  iv: Uint8Array,
  triple: boolean,
): Uint8Array {
  const padded = padPkcs7(plain, 8);
  const result = new Uint8Array(padded.length);
  let previous = iv;

  for (let offset = 0; offset < padded.length; offset += 8) {
    const block = padded.slice(offset, offset + 8);
    const xored = block.map((byte, index) => byte ^ previous[index]);
    const encrypted = triple ? tripleDesEncryptBlock(xored, key) : desEncryptBlock(xored, key);

    result.set(encrypted, offset);
    previous = encrypted;
  }

  return result;
}

function blockCbcDecrypt(
  cipher: Uint8Array,
  key: Uint8Array,
  iv: Uint8Array,
  triple: boolean,
): Uint8Array {
  if (cipher.length === 0 || cipher.length % 8 !== 0) {
    throw new CryptoError('解密失败：密码错误或密文已损坏');
  }

  const result = new Uint8Array(cipher.length);
  let previous = iv;

  for (let offset = 0; offset < cipher.length; offset += 8) {
    const block = cipher.slice(offset, offset + 8);
    const decrypted = triple ? tripleDesDecryptBlock(block, key) : desDecryptBlock(block, key);

    for (let index = 0; index < 8; index++) {
      result[offset + index] = decrypted[index] ^ previous[index];
    }

    previous = block;
  }

  return unpadPkcs7(result, 8);
}

export const desCbc: CipherAlgorithm = {
  id: 'des-cbc',
  name: 'DES-CBC',
  category: 'symmetric',
  secure: false,
  securityNote: '不安全：DES 有效密钥仅 56 位，现代计算资源可在极短时间内暴力破解，且 CBC 无完整性校验。仅用于教学。',
  description: '1970 年代的数据加密标准，已被 AES 取代。',
  keyRequired: true,
  keyPlaceholder: '请输入口令',
  textMode: true,
  fileMode: true,
  encryptBytes(plain, key) {
    ensurePassword(key);
    const salt = randomBytes(SALT_LENGTH);
    const iv = randomBytes(8);
    const derivedKey = deriveKey(key, salt, 8, INSECURE_KDF_ITERATIONS);
    const ciphertext = blockCbcEncrypt(plain, derivedKey, iv, false);

    return concatBytes(salt, iv, ciphertext);
  },
  decryptBytes(cipher, key) {
    ensurePassword(key);
    const headerLength = SALT_LENGTH + 8;

    if (cipher.length < headerLength + 8) {
      throw new CryptoError('密文长度不足或已损坏');
    }

    const salt = cipher.slice(0, SALT_LENGTH);
    const iv = cipher.slice(SALT_LENGTH, headerLength);
    const ciphertext = cipher.slice(headerLength);
    const derivedKey = deriveKey(key, salt, 8, INSECURE_KDF_ITERATIONS);

    return decryptWithGuard(() => blockCbcDecrypt(ciphertext, derivedKey, iv, false));
  },
};

export const tripleDesCbc: CipherAlgorithm = {
  id: '3des-cbc',
  name: '3DES-CBC',
  category: 'symmetric',
  secure: false,
  securityNote: '不安全：3DES 已被 NIST 弃用，64 位分组存在 Sweet32 等碰撞攻击风险，且 CBC 无完整性校验。仅用于兼容旧系统或教学。',
  description: '三重数据加密算法（EDE），对每个分组执行三次 DES 运算。',
  keyRequired: true,
  keyPlaceholder: '请输入口令',
  textMode: true,
  fileMode: true,
  encryptBytes(plain, key) {
    ensurePassword(key);
    const salt = randomBytes(SALT_LENGTH);
    const iv = randomBytes(8);
    const derivedKey = deriveKey(key, salt, 24, INSECURE_KDF_ITERATIONS);
    const ciphertext = blockCbcEncrypt(plain, derivedKey, iv, true);

    return concatBytes(salt, iv, ciphertext);
  },
  decryptBytes(cipher, key) {
    ensurePassword(key);
    const headerLength = SALT_LENGTH + 8;

    if (cipher.length < headerLength + 8) {
      throw new CryptoError('密文长度不足或已损坏');
    }

    const salt = cipher.slice(0, SALT_LENGTH);
    const iv = cipher.slice(SALT_LENGTH, headerLength);
    const ciphertext = cipher.slice(headerLength);
    const derivedKey = deriveKey(key, salt, 24, INSECURE_KDF_ITERATIONS);

    return decryptWithGuard(() => blockCbcDecrypt(ciphertext, derivedKey, iv, true));
  },
};

/** RC4 流密码：已被攻破，仅用于教学演示。 */
export const rc4: CipherAlgorithm = {
  id: 'rc4',
  name: 'RC4',
  category: 'symmetric',
  secure: false,
  securityNote: '不安全：RC4 密钥流存在统计偏差，已被实际攻破（如 WEP、TLS 早期版本），且不提供完整性校验。',
  description: '曾经广泛使用的流密码，通过密钥调度算法生成伪随机密钥流与明文异或。',
  keyRequired: true,
  keyPlaceholder: '请输入口令',
  textMode: true,
  fileMode: true,
  encryptBytes(plain, key) {
    ensurePassword(key);
    const salt = randomBytes(SALT_LENGTH);
    const derivedKey = deriveKey(key, salt, 16, INSECURE_KDF_ITERATIONS);

    return concatBytes(salt, rc4Transform(derivedKey, plain));
  },
  decryptBytes(cipher, key) {
    ensurePassword(key);

    if (cipher.length < SALT_LENGTH) {
      throw new CryptoError('密文长度不足或已损坏');
    }

    const salt = cipher.slice(0, SALT_LENGTH);
    const ciphertext = cipher.slice(SALT_LENGTH);
    const derivedKey = deriveKey(key, salt, 16, INSECURE_KDF_ITERATIONS);

    return rc4Transform(derivedKey, ciphertext);
  },
};

export function rc4Transform(key: Uint8Array, data: Uint8Array): Uint8Array {
  if (key.length === 0) {
    throw new CryptoError('RC4 密钥不能为空');
  }

  const state = new Uint8Array(256);

  for (let index = 0; index < 256; index++) {
    state[index] = index;
  }

  let j = 0;

  for (let i = 0; i < 256; i++) {
    j = (j + state[i] + key[i % key.length]) & 0xff;
    [state[i], state[j]] = [state[j], state[i]];
  }

  const result = new Uint8Array(data.length);
  let i = 0;
  j = 0;

  for (let index = 0; index < data.length; index++) {
    i = (i + 1) & 0xff;
    j = (j + state[i]) & 0xff;
    [state[i], state[j]] = [state[j], state[i]];
    const keyByte = state[(state[i] + state[j]) & 0xff];
    result[index] = data[index] ^ keyByte;
  }

  return result;
}

/** 重复密钥异或：最基础的“加密”，没有任何安全性。 */
export const xor: CipherAlgorithm = {
  id: 'xor',
  name: 'XOR 重复密钥异或',
  category: 'symmetric',
  secure: false,
  securityNote: '不安全：使用固定重复的密钥流与明文异或，攻击者可通过已知明文或频率分析轻松恢复密钥，不能用于保护数据。',
  description: '把口令的 SHA-256 摘要作为重复密钥流，与数据逐字节异或。',
  keyRequired: true,
  keyPlaceholder: '请输入口令',
  textMode: true,
  fileMode: true,
  encryptBytes(plain, key) {
    ensurePassword(key);
    const keyStream = sha256(utf8ToBytes(key));
    const result = new Uint8Array(plain.length);

    for (let index = 0; index < plain.length; index++) {
      result[index] = plain[index] ^ keyStream[index % keyStream.length];
    }

    return result;
  },
  decryptBytes(cipher, key) {
    return xor.encryptBytes(cipher, key);
  },
};

function legacyKey(password: string): Uint8Array {
  const passwordBytes = utf8ToBytes(password);
  const key = new Uint8Array(32).fill(0x30); // '0'
  key.set(passwordBytes.subarray(0, 32));

  return key;
}

/**
 * 兼容 v0.3.x 的旧版 AES-256-CBC 文件格式：
 * 口令 UTF-8 字节补 '0' 到 32 字节作为密钥，IV 取密钥前 16 字节，
 * 每 512 字节明文独立 AES-CBC-PKCS7 加密（密文每块 528 字节）。
 */
export const aes256CbcLegacy: CipherAlgorithm = {
  id: 'aes-cbc-legacy',
  name: 'AES-256-CBC（旧版 v0.3 兼容）',
  category: 'legacy',
  secure: false,
  securityNote: '不安全：旧版实现每 512 字节独立分块加密、无完整性校验，并直接用补零口令作为密钥。仅用于打开旧版本文件，建议解密后立即用 AES-256-GCM 重新加密。',
  description: '兼容 eagle-crypto-app v0.3.x 生成的分块 AES-CBC 文件。',
  keyRequired: true,
  keyPlaceholder: '请输入旧文件加密时使用的口令',
  textMode: false,
  fileMode: true,
  rawFormat: true,
  encryptBytes(plain, key) {
    ensurePassword(key);

    if (plain.length === 0) {
      return new Uint8Array(0);
    }

    const keyBytes = legacyKey(key);
    const iv = keyBytes.slice(0, 16);
    const chunks: Uint8Array[] = [];

    for (let offset = 0; offset < plain.length; offset += LEGACY_CHUNK_SIZE) {
      const chunk = plain.slice(offset, offset + LEGACY_CHUNK_SIZE);
      chunks.push(cbc(keyBytes, iv).encrypt(chunk));
    }

    return concatBytes(...chunks);
  },
  decryptBytes(cipher, key) {
    ensurePassword(key);

    if (cipher.length === 0) {
      return new Uint8Array(0);
    }

    if (cipher.length % 16 !== 0) {
      throw new CryptoError('不是旧版 v0.3 加密文件，或文件已损坏');
    }

    const keyBytes = legacyKey(key);
    const iv = keyBytes.slice(0, 16);
    const chunks: Uint8Array[] = [];

    try {
      let offset = 0;

      // 旧版每 512 字节明文独立加密，完整块密文为 528 字节；
      // 最后一块不足 512 字节，只会按 AES 分组补位到 16 的倍数。
      while (cipher.length - offset > LEGACY_CIPHER_CHUNK_SIZE) {
        chunks.push(cbc(keyBytes, iv).decrypt(cipher.slice(offset, offset + LEGACY_CIPHER_CHUNK_SIZE)));
        offset += LEGACY_CIPHER_CHUNK_SIZE;
      }

      const lastChunk = cipher.slice(offset);
      if (lastChunk.length === 0 || lastChunk.length % 16 !== 0) {
        throw new CryptoError('不是旧版 v0.3 加密文件，或文件已损坏');
      }

      chunks.push(cbc(keyBytes, iv).decrypt(lastChunk));
    } catch {
      throw new CryptoError('解密失败：口令错误或文件已损坏');
    }

    return concatBytes(...chunks);
  },
};
