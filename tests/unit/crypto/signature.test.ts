import { describe, expect, it } from 'vitest';
import { CryptoError, base64Decode, base64Encode } from '@/app/lib/crypto';
import {
  SIGNATURE_ALGORITHMS,
  generateSignatureKeyPair,
  getSignatureAlgorithm,
  signMessage,
  verifyMessage,
} from '@/app/lib/signature';

describe('数字签名算法元数据', () => {
  it('Ed25519 与 ECDSA P-256 标记为安全，HMAC 标记为不安全', () => {
    expect(SIGNATURE_ALGORITHMS.map((algorithm) => algorithm.id)).toEqual([
      'ed25519',
      'ecdsa-p256',
      'hmac-sha256',
    ]);
    expect(SIGNATURE_ALGORITHMS.filter((algorithm) => algorithm.secure).map((item) => item.id)).toEqual([
      'ed25519',
      'ecdsa-p256',
    ]);

    const hmac = getSignatureAlgorithm('hmac-sha256');
    expect(hmac.secure).toBe(false);
    expect(hmac.securityNote).toContain('不安全');
    expect(hmac.keyType).toBe('shared-secret');
    expect(getSignatureAlgorithm('ed25519').keyType).toBe('keypair');
  });

  it('未知算法抛出 CryptoError', () => {
    expect(() => getSignatureAlgorithm('unknown')).toThrow(CryptoError);
  });
});

describe('数字签名实现', () => {
  it('Ed25519 符合 RFC 8032 测试向量', () => {
    const publicKey = '11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=';
    const signature = '5VZDAMNgrHKQhuLMgG6CioSHfx645dl02HPgZSJJAVVfuIIVkKM7rMYeOXAc+bRr0lv18FlbviRlUUFDjnoQCw==';

    expect(verifyMessage('ed25519', publicKey, '', signature)).toBe(true);
    expect(verifyMessage('ed25519', publicKey, 'changed', signature)).toBe(false);
  });

  it.each(['ed25519', 'ecdsa-p256', 'hmac-sha256'])('%s 可以生成密钥、签名并验证', (algorithmId) => {
    const keyPair = generateSignatureKeyPair(algorithmId);
    const message = '数字签名测试 Hello 世界 🔐';
    const signature = signMessage(algorithmId, keyPair.privateKey, message);

    const privateBytes = base64Decode(keyPair.privateKey);
    const publicBytes = base64Decode(keyPair.publicKey);
    const signatureBytes = base64Decode(signature);

    if (algorithmId === 'ed25519') {
      expect(privateBytes.length).toBe(32);
      expect(publicBytes.length).toBe(32);
      expect(signatureBytes.length).toBe(64);
    } else if (algorithmId === 'ecdsa-p256') {
      expect(privateBytes.length).toBe(32);
      expect(publicBytes.length).toBe(65);
      expect(publicBytes[0]).toBe(0x04);
      expect(signatureBytes.length).toBe(64);
    } else {
      expect(keyPair.privateKey).toBe(keyPair.publicKey);
      expect(signatureBytes.length).toBe(32);
    }

    expect(verifyMessage(algorithmId, keyPair.publicKey, message, signature)).toBe(true);
    expect(verifyMessage(algorithmId, keyPair.publicKey, `${message}!`, signature)).toBe(false);
  });

  it.each(['ed25519', 'ecdsa-p256', 'hmac-sha256'])('%s 拒绝错误密钥与篡改签名', (algorithmId) => {
    const first = generateSignatureKeyPair(algorithmId);
    const second = generateSignatureKeyPair(algorithmId);
    const signature = signMessage(algorithmId, first.privateKey, 'message');
    const tamperedBytes = base64Decode(signature);
    tamperedBytes[0] ^= 1;
    const tampered = base64Encode(tamperedBytes);

    expect(verifyMessage(algorithmId, second.publicKey, 'message', signature)).toBe(false);
    expect(verifyMessage(algorithmId, first.publicKey, 'message', tampered)).toBe(false);
  });

  it('缺少密钥或签名时给出明确错误', () => {
    expect(() => signMessage('ed25519', '', 'message')).toThrow('请输入私钥或共享密钥');
    expect(() => verifyMessage('ed25519', '', 'message', 'AAAA')).toThrow('请输入公钥或共享密钥');
    expect(() => verifyMessage('ed25519', 'AAAA', 'message', '')).toThrow('请输入签名');
    expect(() => signMessage('ed25519', base64Encode(new Uint8Array(16)), 'message')).toThrow(CryptoError);
    expect(() => verifyMessage('ed25519', base64Encode(new Uint8Array(16)), 'message', base64Encode(new Uint8Array(64)))).toThrow(CryptoError);
  });

  it('HMAC 使用任意非空共享密钥字符串', () => {
    const signature = signMessage('hmac-sha256', 'shared-secret', 'message');
    expect(verifyMessage('hmac-sha256', 'shared-secret', 'message', signature)).toBe(true);
    expect(verifyMessage('hmac-sha256', 'other-secret', 'message', signature)).toBe(false);
  });
});
