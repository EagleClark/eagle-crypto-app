import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { sm3 } from 'sm-crypto';
import { hexEncode, utf8ToBytes } from '../crypto/bytes';
import { CryptoError } from '../crypto/errors';

export type HashId = 'sha256' | 'sha512' | 'sm3';

export interface HashMeta {
  id: HashId;
  name: string;
  description: string;
}

export const HASH_ALGORITHMS: readonly HashMeta[] = [
  {
    id: 'sha256',
    name: 'SHA-256',
    description: '常用的 SHA-2 系列 256 位摘要算法。',
  },
  {
    id: 'sha512',
    name: 'SHA-512',
    description: 'SHA-2 系列 512 位摘要算法，输出更长。',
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
    case 'sha256':
      return hexEncode(sha256(bytes));
    case 'sha512':
      return hexEncode(sha512(bytes));
    case 'sm3':
      return sm3(text).toLowerCase();
  }
}
