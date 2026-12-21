import { md5, ripemd160, sha1 } from '@noble/hashes/legacy.js';
import { sha224, sha256, sha384, sha512 } from '@noble/hashes/sha2.js';
import { sm3 } from 'sm-crypto';
import { hexEncode, utf8ToBytes } from '../crypto/bytes';
import { CryptoError } from '../crypto/errors';

export type HashId =
  | 'md5'
  | 'sha1'
  | 'sha224'
  | 'sha256'
  | 'sha384'
  | 'sha512'
  | 'ripemd160'
  | 'sm3';

export interface HashMeta {
  id: HashId;
  name: string;
  description: string;
}

export const HASH_ALGORITHMS: readonly HashMeta[] = [
  {
    id: 'md5',
    name: 'MD5',
    description: '输出 128 位摘要；已不适合用于安全场景，仅建议用于文件校验或兼容旧系统。',
  },
  {
    id: 'sha1',
    name: 'SHA-1',
    description: '输出 160 位摘要；已不再具备碰撞安全，仅建议用于兼容旧系统或非安全校验。',
  },
  {
    id: 'sha224',
    name: 'SHA-224',
    description: 'SHA-2 系列 224 位摘要算法。',
  },
  {
    id: 'sha256',
    name: 'SHA-256',
    description: '常用的 SHA-2 系列 256 位摘要算法。',
  },
  {
    id: 'sha384',
    name: 'SHA-384',
    description: 'SHA-2 系列 384 位摘要算法。',
  },
  {
    id: 'sha512',
    name: 'SHA-512',
    description: 'SHA-2 系列 512 位摘要算法，输出更长。',
  },
  {
    id: 'ripemd160',
    name: 'RIPEMD-160',
    description: '输出 160 位摘要，常用于区块链等兼容场景。',
  },
  {
    id: 'sm3',
    name: 'SM3（国密）',
    description: '中国国家密码标准 SM3 密码杂凑算法，输出 256 位摘要。',
  },
];

export function getHashAlgorithm(hashId: string): HashMeta {
  const algorithm = HASH_ALGORITHMS.find((item) => item.id === hashId);

  if (!algorithm) {
    throw new CryptoError(`未知的摘要算法：${hashId}`);
  }

  return algorithm;
}

export function computeHash(hashId: string, text: string): string {
  const algorithm = getHashAlgorithm(hashId);
  const bytes = utf8ToBytes(text);

  switch (algorithm.id) {
    case 'md5':
      return hexEncode(md5(bytes));
    case 'sha1':
      return hexEncode(sha1(bytes));
    case 'sha224':
      return hexEncode(sha224(bytes));
    case 'sha256':
      return hexEncode(sha256(bytes));
    case 'sha384':
      return hexEncode(sha384(bytes));
    case 'sha512':
      return hexEncode(sha512(bytes));
    case 'ripemd160':
      return hexEncode(ripemd160(bytes));
    case 'sm3':
      return sm3(text).toLowerCase();
  }
}
