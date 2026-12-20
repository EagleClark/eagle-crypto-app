import { describe, expect, it } from 'vitest';
import { CryptoError, base64Decode, hexDecode } from '@/app/lib/crypto';
import {
  SIGNATURE_ALGORITHMS,
  generateSignatureKeyPair,
  generateSignatureKeyPairAsync,
  getSignatureAlgorithm,
  signMessage,
  signMessageAsync,
  verifyMessage,
  verifyMessageAsync,
} from '@/app/lib/signature';

const ALGORITHM_IDS = [
  'ed25519',
  'ecdsa-p256',
  'ecdsa-p384',
  'ecdsa-secp256k1',
  'rsa-pss-sha256',
  'sm2',
  'hmac-sha256',
] as const;

describe('数字签名算法元数据', () => {
  it('提供 6 种安全算法与 1 种不安全的共享密钥算法', () => {
    expect(SIGNATURE_ALGORITHMS.map((algorithm) => algorithm.id)).toEqual([...ALGORITHM_IDS]);
    expect(SIGNATURE_ALGORITHMS.filter((algorithm) => algorithm.secure).map((item) => item.id)).toEqual([
      'ed25519',
      'ecdsa-p256',
      'ecdsa-p384',
      'ecdsa-secp256k1',
      'rsa-pss-sha256',
      'sm2',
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

  it.each(ALGORITHM_IDS)('%s 可以生成密钥、签名并验证，且拒绝错误消息/密钥/篡改', async (algorithmId) => {
    const keyPair = await generateSignatureKeyPairAsync(algorithmId);
    const message = '数字签名测试 Hello 世界 🔐';
    const signature = await signMessageAsync(algorithmId, keyPair.privateKey, message);

    expect(await verifyMessageAsync(algorithmId, keyPair.publicKey, message, signature)).toBe(true);
    expect(await verifyMessageAsync(algorithmId, keyPair.publicKey, `${message}!`, signature)).toBe(false);

    const signatureBytes = base64Decode(signature);
    if (algorithmId === 'ed25519') {
      expect(base64Decode(keyPair.privateKey).length).toBe(32);
      expect(base64Decode(keyPair.publicKey).length).toBe(32);
      expect(signatureBytes.length).toBe(64);
    } else if (algorithmId === 'ecdsa-p256') {
      expect(base64Decode(keyPair.privateKey).length).toBe(32);
      expect(base64Decode(keyPair.publicKey).length).toBe(65);
      expect(signatureBytes.length).toBe(64);
    } else if (algorithmId === 'ecdsa-p384') {
      expect(base64Decode(keyPair.privateKey).length).toBe(48);
      expect(base64Decode(keyPair.publicKey).length).toBe(97);
      expect(signatureBytes.length).toBe(96);
    } else if (algorithmId === 'ecdsa-secp256k1') {
      expect(base64Decode(keyPair.privateKey).length).toBe(32);
      expect(base64Decode(keyPair.publicKey).length).toBe(65);
      expect(signatureBytes.length).toBe(64);
    } else if (algorithmId === 'rsa-pss-sha256') {
      expect(keyPair.privateKey).toContain('BEGIN PRIVATE KEY');
      expect(keyPair.publicKey).toContain('BEGIN PUBLIC KEY');
      expect(signatureBytes.length).toBe(384);
    } else if (algorithmId === 'sm2') {
      expect(keyPair.privateKey).toMatch(/^[0-9a-f]{64}$/);
      expect(keyPair.publicKey).toMatch(/^04[0-9a-f]{128}$/);
      expect(signatureBytes.length).toBe(64);
    } else {
      expect(keyPair.privateKey).toBe(keyPair.publicKey);
      expect(signatureBytes.length).toBe(32);
    }

    const tamperedBytes = new Uint8Array(signatureBytes);
    tamperedBytes[0] ^= 1;
    const tampered = Buffer.from(tamperedBytes).toString('base64');
    expect(await verifyMessageAsync(algorithmId, keyPair.publicKey, message, tampered)).toBe(false);

    const secondKeyPair = await generateSignatureKeyPairAsync(algorithmId);
    expect(await verifyMessageAsync(algorithmId, secondKeyPair.publicKey, message, signature)).toBe(false);
  });

  it('缺少密钥或签名时给出明确错误', async () => {
    expect(() => signMessage('ed25519', '', 'message')).toThrow('请输入私钥或共享密钥');
    expect(() => verifyMessage('ed25519', '', 'message', 'AAAA')).toThrow('请输入公钥或共享密钥');
    expect(() => verifyMessage('ed25519', 'AAAA', 'message', '')).toThrow('请输入签名');
    await expect(signMessageAsync('ed25519', '', 'message')).rejects.toThrow('请输入私钥或共享密钥');
    await expect(verifyMessageAsync('ed25519', '', 'message', 'AAAA')).rejects.toThrow('请输入公钥或共享密钥');
    await expect(verifyMessageAsync('ed25519', 'AAAA', 'message', '')).rejects.toThrow('请输入签名');
  });

  it('HMAC 使用任意非空共享密钥字符串', async () => {
    const signature = await signMessageAsync('hmac-sha256', 'shared-secret', 'message');
    expect(await verifyMessageAsync('hmac-sha256', 'shared-secret', 'message', signature)).toBe(true);
    expect(await verifyMessageAsync('hmac-sha256', 'other-secret', 'message', signature)).toBe(false);
  });

  it('RSA 的同步接口会提示使用异步接口', () => {
    expect(() => generateSignatureKeyPair('rsa-pss-sha256')).toThrow('异步');
    expect(() => signMessage('rsa-pss-sha256', 'x', 'message')).toThrow('异步');
    expect(() => verifyMessage('rsa-pss-sha256', 'x', 'message', 'AAAA')).toThrow('异步');
  });

  it('SM2 十六进制密钥经过规范化后可以签名与验签', async () => {
    const keyPair = await generateSignatureKeyPairAsync('sm2');
    const signature = await signMessageAsync('sm2', keyPair.privateKey.toUpperCase(), 'sm2 message');
    const publicKeyWithoutPrefix = keyPair.publicKey.slice(2);
    expect(await verifyMessageAsync('sm2', publicKeyWithoutPrefix, 'sm2 message', signature)).toBe(true);
    expect(hexDecode(keyPair.privateKey).length).toBe(32);
  });
});
