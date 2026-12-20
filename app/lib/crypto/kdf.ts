import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha512 } from '@noble/hashes/sha2.js';

/** OWASP 对 PBKDF2-HMAC-SHA512 的推荐迭代次数。 */
export const PBKDF2_ITERATIONS = 210_000;

/**
 * 仅用于明确标记为“不安全”的算法。
 * 降低这些算法在单元测试和交互中的耗时，并不影响它们“不安全”的结论。
 */
export const INSECURE_KDF_ITERATIONS = 10_000;

export function deriveKey(
  password: string,
  salt: Uint8Array,
  length: number,
  iterations: number = PBKDF2_ITERATIONS,
): Uint8Array {
  return pbkdf2(sha512, password, salt, { c: iterations, dkLen: length });
}
