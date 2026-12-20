import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { base64Decode, hexDecode } from '@/app/lib/crypto';
import {
  normalizeEncryptionKey,
  normalizeRsaPrivateKey,
  normalizeRsaPublicKey,
  normalizeSignatureKey,
} from '@/app/lib/crypto/keyFormats';
import {
  signMessageAsync,
  verifyMessageAsync,
} from '@/app/lib/signature';

function fixture(name: string): string {
  return readFileSync(`tests/fixtures/certs/${name}`, 'utf8');
}

describe('RSA 密钥与证书规范化', () => {
  it('公钥 PEM 与 X.509 证书提取出相同的 SPKI', () => {
    const publicKey = normalizeRsaPublicKey(fixture('rsa-public.pem'));
    const certSpki = normalizeRsaPublicKey(fixture('rsa-cert.pem'));

    expect(certSpki).toBe(publicKey);
    expect(base64Decode(certSpki).length).toBeGreaterThan(200);
  });

  it('PKCS#8 私钥可以签名，证书可以作为公钥验签', async () => {
    const privateKey = fixture('rsa-key.pem');
    const signature = await signMessageAsync('rsa-pss-sha256', privateKey, 'certificate test');

    expect(
      await verifyMessageAsync('rsa-pss-sha256', fixture('rsa-cert.pem'), 'certificate test', signature),
    ).toBe(true);
    expect(
      await verifyMessageAsync('rsa-pss-sha256', fixture('rsa-cert.pem'), 'other', signature),
    ).toBe(false);
  });

  it('规范化后的私钥是 PKCS#8 DER 的 Base64', () => {
    const normalized = normalizeRsaPrivateKey(fixture('rsa-key.pem'));
    expect(base64Decode(normalized)[0]).toBe(0x30);
  });
});

describe('ECDSA / Ed25519 密钥与证书规范化', () => {
  it('SEC1 EC 私钥与 X.509 证书可以配合签名验签', async () => {
    const privateKey = normalizeSignatureKey('ecdsa-p256', 'private', fixture('ec-key.pem'));
    const certPublicKey = normalizeSignatureKey('ecdsa-p256', 'public', fixture('ec-cert.pem'));
    const pemPublicKey = normalizeSignatureKey('ecdsa-p256', 'public', fixture('ec-public.pem'));

    expect(base64Decode(privateKey).length).toBe(32);
    expect(base64Decode(certPublicKey).length).toBe(65);
    expect(certPublicKey).toBe(pemPublicKey);

    const signature = await signMessageAsync('ecdsa-p256', fixture('ec-key.pem'), 'ec message');
    expect(await verifyMessageAsync('ecdsa-p256', fixture('ec-cert.pem'), 'ec message', signature)).toBe(true);
  });

  it('证书曲线与算法不匹配时拒绝', () => {
    expect(() => normalizeSignatureKey('ecdsa-p384', 'public', fixture('ec-cert.pem'))).toThrow(
      '曲线与所选算法不匹配',
    );
  });

  it('Ed25519 PKCS#8 私钥与证书可以签名验签', async () => {
    const privateKey = normalizeSignatureKey('ed25519', 'private', fixture('ed25519-key.pem'));
    const certPublicKey = normalizeSignatureKey('ed25519', 'public', fixture('ed25519-cert.pem'));
    const publicKey = normalizeSignatureKey('ed25519', 'public', fixture('ed25519-public.pem'));

    expect(base64Decode(privateKey).length).toBe(32);
    expect(certPublicKey).toBe(publicKey);

    const signature = await signMessageAsync('ed25519', fixture('ed25519-key.pem'), 'ed message');
    expect(await verifyMessageAsync('ed25519', fixture('ed25519-cert.pem'), 'ed message', signature)).toBe(true);
  });
});

describe('SM2 密钥与证书规范化', () => {
  it('PKCS#8 私钥与 X.509 证书可以签名验签', async () => {
    const privateKey = normalizeSignatureKey('sm2', 'private', fixture('sm2-key.pem'));
    const certPublicKey = normalizeSignatureKey('sm2', 'public', fixture('sm2-cert.pem'));

    expect(privateKey).toMatch(/^[0-9a-f]{64}$/);
    expect(certPublicKey).toMatch(/^04[0-9a-f]{128}$/);
    expect(hexDecode(privateKey).length).toBe(32);

    const signature = await signMessageAsync('sm2', fixture('sm2-key.pem'), 'sm2 cert message');
    expect(await verifyMessageAsync('sm2', fixture('sm2-cert.pem'), 'sm2 cert message', signature)).toBe(true);
  });
});

describe('加密算法密钥规范化', () => {
  it('RSA / SM2 支持从证书提取公钥', () => {
    expect(normalizeEncryptionKey('rsa-oaep-sha256', 'public', fixture('rsa-cert.pem'))).toBe(
      normalizeEncryptionKey('rsa-oaep-sha256', 'public', fixture('rsa-public.pem')),
    );

    const sm2Public = normalizeEncryptionKey('sm2', 'public', fixture('sm2-cert.pem'));
    expect(sm2Public).toMatch(/^04[0-9a-f]{128}$/);

    const sm2Private = normalizeEncryptionKey('sm2', 'private', fixture('sm2-key.pem'));
    expect(sm2Private).toMatch(/^[0-9a-f]{64}$/);
  });

  it('普通密码算法直接返回原字符串', () => {
    expect(normalizeEncryptionKey('aes-256-gcm', 'public', 'password')).toBe('password');
    expect(normalizeEncryptionKey('aes-256-gcm', 'private', 'password')).toBe('password');
  });
});
