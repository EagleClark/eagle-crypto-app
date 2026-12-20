import { sm4 } from 'sm-crypto';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import {
  concatBytes,
  constantTimeEqual,
  hexDecode,
  hexEncode,
} from '../bytes';
import { CryptoError } from '../errors';
import { deriveKey, PBKDF2_ITERATIONS } from '../kdf';
import type { CipherAlgorithm } from '../types';

const SALT_LENGTH = 16;
const IV_LENGTH = 16;
const HMAC_LENGTH = 32;

function sm4CbcEncrypt(key: Uint8Array, iv: Uint8Array, plain: Uint8Array): Uint8Array {
  const result = sm4.encrypt(Array.from(plain), hexEncode(key), {
    mode: 'cbc',
    iv: hexEncode(iv),
    padding: 'pkcs#7',
    output: 'array',
  });

  return new Uint8Array(result);
}

function sm4CbcDecrypt(key: Uint8Array, iv: Uint8Array, ciphertext: Uint8Array): Uint8Array {
  try {
    const result = sm4.decrypt(Array.from(ciphertext), hexEncode(key), {
      mode: 'cbc',
      iv: hexEncode(iv),
      padding: 'pkcs#7',
      output: 'array',
    });

    return new Uint8Array(result);
  } catch (error) {
    if (error instanceof CryptoError) {
      throw error;
    }

    throw new CryptoError('解密失败：密码错误或密文已损坏');
  }
}

export const sm4CbcHmac: CipherAlgorithm = {
  id: 'sm4-cbc-hmac',
  name: 'SM4-CBC + HMAC-SHA256（国密）',
  category: 'aead',
  secure: true,
  securityNote: '推荐使用：国密 SM4-CBC 配合 HMAC-SHA256（Encrypt-then-MAC），可检测密文篡改；PBKDF2-HMAC-SHA512（210,000 次）派生加密密钥与认证密钥，每次加密生成随机盐和 IV。',
  description: '中国国家密码标准 SM4 分组密码（128 位密钥），CBC 模式叠加 HMAC-SHA256 完整性校验。',
  keyRequired: true,
  keyPlaceholder: '请输入口令（用于派生 SM4 密钥与认证密钥）',
  textMode: true,
  fileMode: true,
  encryptBytes(plain, key) {
    if (key.length === 0) {
      throw new CryptoError('请输入密钥');
    }

    const salt = randomBytes(SALT_LENGTH);
    const iv = randomBytes(IV_LENGTH);
    const derived = deriveKey(key, salt, 48, PBKDF2_ITERATIONS);
    const ciphertext = sm4CbcEncrypt(derived.slice(0, 16), iv, plain);
    const body = concatBytes(salt, iv, ciphertext);
    const mac = hmac(sha256, derived.slice(16, 48), body);

    return concatBytes(body, mac);
  },
  decryptBytes(cipher, key) {
    if (key.length === 0) {
      throw new CryptoError('请输入密钥');
    }

    if (cipher.length < SALT_LENGTH + IV_LENGTH + 16 + HMAC_LENGTH) {
      throw new CryptoError('密文长度不足或已损坏');
    }

    const mac = cipher.slice(cipher.length - HMAC_LENGTH);
    const body = cipher.slice(0, cipher.length - HMAC_LENGTH);
    const salt = body.slice(0, SALT_LENGTH);
    const iv = body.slice(SALT_LENGTH, SALT_LENGTH + IV_LENGTH);
    const ciphertext = body.slice(SALT_LENGTH + IV_LENGTH);
    const derived = deriveKey(key, salt, 48, PBKDF2_ITERATIONS);
    const expectedMac = hmac(sha256, derived.slice(16, 48), body);

    if (!constantTimeEqual(mac, expectedMac)) {
      throw new CryptoError('解密失败：密码错误或密文已被篡改');
    }

    return sm4CbcDecrypt(derived.slice(0, 16), iv, ciphertext);
  },
};

/** 导出供单元测试验证 sm-crypto 与标准向量一致。 */
export function sm4CbcTransformForTest(key: string, iv: string, data: Uint8Array) {
  return sm4CbcEncrypt(hexDecode(key), hexDecode(iv), data);
}
