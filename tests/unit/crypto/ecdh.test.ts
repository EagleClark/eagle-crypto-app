import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CryptoError, base64Decode } from '@/app/lib/crypto';
import {
  ECDH_ALGORITHMS,
  computeSharedSecret,
  generateEcdhKeyPair,
  normalizeEcdhKey,
} from '@/app/lib/ecdh';

const ALGORITHMS = ['ecdh-p256', 'ecdh-p384', 'ecdh-secp256k1'] as const;

describe('ECDH 密钥协商', () => {
  it('提供 P-256 / P-384 / secp256k1 三种安全算法', () => {
    expect(ECDH_ALGORITHMS.map((algorithm) => algorithm.id)).toEqual([...ALGORITHMS]);
    expect(ECDH_ALGORITHMS.every((algorithm) => algorithm.secure)).toBe(true);
  });

  it.each(ALGORITHMS)('%s 双方使用各自私钥和对方公钥得到相同共享密钥', (algorithmId) => {
    const alice = generateEcdhKeyPair(algorithmId);
    const bob = generateEcdhKeyPair(algorithmId);
    const aliceSecret = computeSharedSecret(algorithmId, alice.privateKey, bob.publicKey);
    const bobSecret = computeSharedSecret(algorithmId, bob.privateKey, alice.publicKey);

    expect(aliceSecret).toBe(bobSecret);
    const expectedLength = algorithmId === 'ecdh-p384' ? 48 : 32;
    expect(base64Decode(aliceSecret).length).toBe(expectedLength);
    expect(aliceSecret).not.toBe(alice.publicKey);
  });

  it('支持从 X.509 证书提取公钥并参与协商', () => {
    const privateKey = normalizeEcdhKey(
      'ecdh-p256',
      'private',
      readFileSync('tests/fixtures/certs/ec-key.pem', 'utf8'),
    );
    const certPublicKey = readFileSync('tests/fixtures/certs/ec-cert.pem', 'utf8');
    const publicKeyPem = readFileSync('tests/fixtures/certs/ec-public.pem', 'utf8');
    const secretFromCert = computeSharedSecret('ecdh-p256', privateKey, certPublicKey);
    const secretFromPublicKey = computeSharedSecret('ecdh-p256', privateKey, publicKeyPem);

    expect(secretFromCert).toBe(secretFromPublicKey);
    expect(base64Decode(secretFromCert).length).toBe(32);
  });

  it('拒绝无效密钥与曲线不匹配的公钥', () => {
    const p256 = generateEcdhKeyPair('ecdh-p256');
    const p384 = generateEcdhKeyPair('ecdh-p384');

    expect(() => computeSharedSecret('ecdh-p256', 'not-a-key', p256.publicKey)).toThrow(CryptoError);
    expect(() => computeSharedSecret('ecdh-p256', p256.privateKey, p384.publicKey)).toThrow(CryptoError);
    expect(() => computeSharedSecret('ecdh-unknown', p256.privateKey, p256.publicKey)).toThrow(CryptoError);
  });
});
