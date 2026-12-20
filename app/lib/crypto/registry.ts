import { CryptoError } from './errors';
import { atbash, base64, caesar, hex, rot13, vigenere } from './algorithms/classical';
import {
  aes128Ecb,
  aes256Cbc,
  aes256CbcHmac,
  aes256CbcLegacy,
  aes256Gcm,
  desCbc,
  rc4,
  tripleDesCbc,
  xchacha20Poly1305,
  xor,
} from './algorithms/modern';
import { sm4CbcHmac } from './algorithms/sm4';
import type { AlgorithmMeta, CipherAlgorithm } from './types';

export const ALGORITHMS: readonly CipherAlgorithm[] = [
  // 安全 / 推荐
  aes256Gcm,
  xchacha20Poly1305,
  aes256CbcHmac,
  sm4CbcHmac,
  // 不安全 / 仅用于教学或兼容
  aes256Cbc,
  aes128Ecb,
  desCbc,
  tripleDesCbc,
  rc4,
  xor,
  vigenere,
  caesar,
  rot13,
  atbash,
  base64,
  hex,
  aes256CbcLegacy,
];

const ALGORITHM_MAP = new Map<string, CipherAlgorithm>(ALGORITHMS.map((algorithm) => [algorithm.id, algorithm]));

function toMeta(algorithm: CipherAlgorithm): AlgorithmMeta {
  return {
    id: algorithm.id,
    name: algorithm.name,
    category: algorithm.category,
    secure: algorithm.secure,
    securityNote: algorithm.securityNote,
    description: algorithm.description,
    keyRequired: algorithm.keyRequired,
    keyPlaceholder: algorithm.keyPlaceholder,
    textMode: algorithm.textMode,
    fileMode: algorithm.fileMode,
    rawFormat: algorithm.rawFormat,
  };
}

export function getAlgorithm(id: string): CipherAlgorithm {
  const algorithm = ALGORITHM_MAP.get(id);

  if (!algorithm) {
    throw new CryptoError(`未知的算法：${id}`);
  }

  return algorithm;
}

export function getAlgorithmMeta(id: string): AlgorithmMeta {
  return toMeta(getAlgorithm(id));
}

export function listAlgorithmMeta(filter?: { textMode?: boolean; fileMode?: boolean }): AlgorithmMeta[] {
  return ALGORITHMS.filter((algorithm) => {
    if (filter?.textMode !== undefined && algorithm.textMode !== filter.textMode) {
      return false;
    }

    if (filter?.fileMode !== undefined && algorithm.fileMode !== filter.fileMode) {
      return false;
    }

    return true;
  }).map(toMeta);
}

export function listSecureAlgorithms(): AlgorithmMeta[] {
  return ALGORITHMS.filter((algorithm) => algorithm.secure).map(toMeta);
}

export function listInsecureAlgorithms(): AlgorithmMeta[] {
  return ALGORITHMS.filter((algorithm) => !algorithm.secure).map(toMeta);
}
