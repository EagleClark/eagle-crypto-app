import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CryptoError, utf8ToBytes, bytesToUtf8 } from '@/app/lib/crypto';
import {
  ASYMMETRIC_ALGORITHMS,
  decryptAsymmetricPayload,
  encryptAsymmetricPayload,
  generateAsymmetricKeyPair,
  isAsymmetricEncryptionAlgorithm,
} from '@/app/lib/crypto/asymmetric';

function fixture(name: string): string {
  return readFileSync(`tests/fixtures/certs/${name}`, 'utf8');
}

describe('非对称加密元数据', () => {
  it('提供安全的 RSA-OAEP、SM2 与 ECDH 混合加密算法', () => {
    expect(ASYMMETRIC_ALGORITHMS.map((algorithm) => algorithm.id)).toEqual([
      'rsa-oaep-sha256',
      'sm2',
      'ecdh-p256',
      'ecdh-p384',
      'ecdh-secp256k1',
    ]);
    expect(ASYMMETRIC_ALGORITHMS.every((algorithm) => algorithm.secure)).toBe(true);
    expect(isAsymmetricEncryptionAlgorithm('rsa-oaep-sha256')).toBe(true);
    expect(isAsymmetricEncryptionAlgorithm('sm2')).toBe(true);
    expect(isAsymmetricEncryptionAlgorithm('ecdh-p256')).toBe(true);
    expect(isAsymmetricEncryptionAlgorithm('aes-256-gcm')).toBe(false);
  });
});

describe('非对称加密实现', () => {
  it.each([
    'rsa-oaep-sha256',
    'sm2',
    'ecdh-p256',
    'ecdh-p384',
    'ecdh-secp256k1',
  ])('%s 生成密钥、加密并解密', async (algorithmId) => {
    const keyPair = await generateAsymmetricKeyPair(algorithmId);
    const plain = utf8ToBytes('非对称加密测试 Hello 世界 🔐\n' + 'data'.repeat(200));
    const cipher = await encryptAsymmetricPayload(algorithmId, plain, keyPair.publicKey);

    expect(cipher).not.toEqual(plain);
    const decrypted = await decryptAsymmetricPayload(algorithmId, cipher, keyPair.privateKey);
    expect(bytesToUtf8(decrypted)).toBe(bytesToUtf8(plain));

    const tampered = new Uint8Array(cipher);
    tampered[tampered.length - 1] ^= 1;
    await expect(
      decryptAsymmetricPayload(algorithmId, tampered, keyPair.privateKey),
    ).rejects.toThrow(CryptoError);

    const wrongKeyPair = await generateAsymmetricKeyPair(algorithmId);
    await expect(
      decryptAsymmetricPayload(algorithmId, cipher, wrongKeyPair.privateKey),
    ).rejects.toThrow(CryptoError);
  });

  it('RSA 可以使用 X.509 证书加密、私钥解密', async () => {
    const plain = utf8ToBytes('certificate encryption');
    const cipher = await encryptAsymmetricPayload(
      'rsa-oaep-sha256',
      plain,
      fixture('rsa-cert.pem'),
    );
    const decrypted = await decryptAsymmetricPayload(
      'rsa-oaep-sha256',
      cipher,
      fixture('rsa-key.pem'),
    );
    expect(bytesToUtf8(decrypted)).toBe('certificate encryption');
  });

  it('SM2 可以使用 X.509 证书加密、私钥解密', async () => {
    const plain = utf8ToBytes('SM2 certificate encryption');
    const cipher = await encryptAsymmetricPayload('sm2', plain, fixture('sm2-cert.pem'));
    const decrypted = await decryptAsymmetricPayload('sm2', cipher, fixture('sm2-key.pem'));
    expect(bytesToUtf8(decrypted)).toBe('SM2 certificate encryption');
  });

  it('ECDH 可以使用 X.509 证书加密、私钥解密', async () => {
    const plain = utf8ToBytes('ECDH certificate encryption');
    const cipher = await encryptAsymmetricPayload('ecdh-p256', plain, fixture('ec-cert.pem'));
    const decrypted = await decryptAsymmetricPayload('ecdh-p256', cipher, fixture('ec-key.pem'));
    expect(bytesToUtf8(decrypted)).toBe('ECDH certificate encryption');
  });

  it('拒绝无效的公钥/证书', async () => {
    await expect(
      encryptAsymmetricPayload('rsa-oaep-sha256', utf8ToBytes('x'), 'not a key'),
    ).rejects.toThrow(CryptoError);
    await expect(
      encryptAsymmetricPayload('sm2', utf8ToBytes('x'), 'not a key'),
    ).rejects.toThrow(CryptoError);
    await expect(
      encryptAsymmetricPayload('ecdh-p256', utf8ToBytes('x'), 'not a key'),
    ).rejects.toThrow(CryptoError);
    await expect(
      decryptAsymmetricPayload('rsa-oaep-sha256', new Uint8Array(20), 'not a key'),
    ).rejects.toThrow(CryptoError);
  });
});
