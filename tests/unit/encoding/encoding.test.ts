import { describe, expect, it } from 'vitest';
import { CryptoError } from '@/app/lib/crypto';
import {
  ENCODINGS,
  decodeBytes,
  decodeText,
  encodeBytes,
  encodeText,
  getEncoding,
} from '@/app/lib/encoding';

describe('编码元数据', () => {
  it('编码列表不包含安全级别标记', () => {
    expect(ENCODINGS.map((encoding) => encoding.id)).toEqual(['base64', 'hex', 'url']);

    for (const encoding of ENCODINGS) {
      expect('secure' in encoding).toBe(false);
      expect(encoding.description.length).toBeGreaterThan(0);
    }

    expect(getEncoding('url').file).toBe(false);
    expect(() => getEncoding('unknown')).toThrow(CryptoError);
  });
});

describe('文本编码', () => {
  it('Base64 / Hex / URL 编码与解码往返', () => {
    const text = 'Hello 世界 🔐';
    expect(decodeText('base64', encodeText('base64', text))).toBe(text);
    expect(decodeText('hex', encodeText('hex', text))).toBe(text);

    expect(encodeText('base64', 'hello')).toBe('aGVsbG8=');
    expect(encodeText('hex', 'hello')).toBe('68656c6c6f');
    expect(encodeText('url', 'a b&c/中文')).toBe('a%20b%26c%2F%E4%B8%AD%E6%96%87');
    expect(decodeText('url', 'a%20b%26c%2F%E4%B8%AD%E6%96%87')).toBe('a b&c/中文');
  });

  it('支持格式错误的输入给出明确错误', () => {
    expect(() => decodeText('base64', 'not base64!')).toThrow('不是有效的 Base64 文本');
    expect(() => decodeText('hex', 'abc')).toThrow('不是有效的十六进制文本');
    expect(() => decodeText('url', '%E0%A4%A')).toThrow('不是有效的 URL 编码文本');
  });
});

describe('文件编码', () => {
  const binary = new Uint8Array(Array.from({ length: 256 }, (_, index) => index));

  it('Base64 / Hex 支持任意二进制数据往返', () => {
    for (const encodingId of ['base64', 'hex']) {
      const encoded = encodeBytes(encodingId, binary);
      expect(decodeBytes(encodingId, encoded)).toEqual(binary);
    }
  });

  it('URL 编码不支持文件', () => {
    expect(() => encodeBytes('url', binary)).toThrow(CryptoError);
    expect(() => decodeBytes('url', new TextEncoder().encode('abc'))).toThrow(CryptoError);
  });

  it('拒绝非法的文件内容', () => {
    expect(() => decodeBytes('base64', new TextEncoder().encode('not-base64!'))).toThrow(CryptoError);
    expect(() => decodeBytes('hex', new TextEncoder().encode('zz'))).toThrow(CryptoError);
  });
});
