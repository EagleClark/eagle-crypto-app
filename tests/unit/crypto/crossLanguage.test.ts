import { describe, expect, it } from 'vitest';
import {
  base64Decode,
  decryptBytes,
  decryptText,
} from '@/app/lib/crypto';
import { verifyMessage } from '@/app/lib/signature';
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

  it('TypeScript 可以验证 Rust 生成的签名', () => {
    for (const [algorithmId, item] of Object.entries(fixtures.signatures.rustToTs)) {
      expect(
        verifyMessage(
          algorithmId,
          item.publicKey,
          fixtures.signatures.message,
          item.signature,
        ),
      ).toBe(true);
    }
  });
});
