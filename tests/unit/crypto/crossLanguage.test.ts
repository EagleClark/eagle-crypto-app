import { describe, expect, it } from 'vitest';
import {
  base64Decode,
  decryptBytes,
  decryptText,
} from '@/app/lib/crypto';
import { decryptTextRuntime } from '@/app/lib/crypto/runtime';
import { computeSharedSecret } from '@/app/lib/ecdh';
import { verifyMessageAsync } from '@/app/lib/signature';
import fixtures from '../../fixtures/cross-language.json';

describe('Rust 与 TypeScript 跨语言兼容', () => {
  it('TypeScript 可以解密 Rust 生成的密文', () => {
    for (const [algorithmId, cipher] of Object.entries(fixtures.encryption.rustToTs)) {
      expect(decryptText(algorithmId, cipher, fixtures.key)).toBe(fixtures.message);
    }

    const legacyPlain = decryptBytes(
      'aes-cbc-legacy',
      base64Decode(fixtures.legacy.rustToTs),
      fixtures.legacy.key,
    );

    expect(Array.from(legacyPlain)).toEqual(
      Array.from(base64Decode(fixtures.legacy.plainBase64)),
    );
  });

  it('TypeScript 可以解密 Rust 生成的非对称密文', async () => {
    for (const [algorithmId, item] of Object.entries(fixtures.asymmetric.rustToTs)) {
      const privateKey = new TextDecoder().decode(base64Decode(item.privateKeyBase64));
      expect(
        await decryptTextRuntime(algorithmId, item.ciphertext, privateKey),
      ).toBe(fixtures.asymmetric.message);
    }
  });

  it('TypeScript 可以验证 Rust 生成的签名', async () => {
    for (const [algorithmId, item] of Object.entries(fixtures.signatures.rustToTs)) {
      const publicKey = new TextDecoder().decode(base64Decode(item.publicKeyBase64));
      expect(
        await verifyMessageAsync(
          algorithmId,
          publicKey,
          fixtures.signatures.message,
          item.signature,
        ),
      ).toBe(true);
    }
  });

  it('TypeScript 可以复现 Rust 生成的 ECDH 共享密钥', () => {
    for (const [algorithmId, item] of Object.entries(fixtures.ecdh.rustToTs)) {
      const privateKey = new TextDecoder().decode(base64Decode(item.privateKeyBase64));
      const publicKey = new TextDecoder().decode(base64Decode(item.publicKeyBase64));

      expect(computeSharedSecret(algorithmId, privateKey, publicKey)).toBe(item.sharedSecret);
    }
  });
});
