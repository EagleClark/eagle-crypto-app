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
import { HASH_ALGORITHMS, computeHash, computeHashBytes } from '@/app/lib/encoding/hash';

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

describe('摘要算法', () => {
  it('提供 MD5 / SHA-1 / SHA-2 / RIPEMD-160 / SM3，并符合已知测试向量', () => {
    expect(HASH_ALGORITHMS.map((algorithm) => algorithm.id)).toEqual([
      'md5',
      'sha1',
      'sha224',
      'sha256',
      'sha384',
      'sha512',
      'ripemd160',
      'sm3',
    ]);
    expect(HASH_ALGORITHMS.map((algorithm) => algorithm.secure)).toEqual([
      false,
      false,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);

    expect(computeHash('md5', 'abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(computeHash('sha1', 'abc')).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(computeHash('sha224', 'abc')).toBe(
      '23097d223405d8228642a477bda255b32aadbce4bda0b3f7e36c9da7',
    );
    expect(computeHash('sha256', 'abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(computeHash('sm3', 'abc')).toBe(
      '66c7f0f462eeedd9d1f2d46bdc10e4e24167c4875cf2f7a2297da02b8f4ba8e0',
    );
    expect(computeHash('sha512', 'abc')).toBe(
      'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
    );
    expect(computeHash('sha384', 'abc')).toBe(
      'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7',
    );
    expect(computeHash('ripemd160', 'abc')).toBe('8eb208f7e05d987a9b044a8e98c6b087f15a0bfc');
  });

  it('中文与 emoji 也能计算摘要，未知算法报错', () => {
    expect(computeHash('md5', '摘要 🔐')).toMatch(/^[0-9a-f]{32}$/);
    expect(computeHash('sha1', '摘要 🔐')).toMatch(/^[0-9a-f]{40}$/);
    expect(computeHash('sha256', '摘要 🔐')).toMatch(/^[0-9a-f]{64}$/);
    expect(computeHash('sha512', '摘要 🔐')).toMatch(/^[0-9a-f]{128}$/);
    expect(computeHash('sm3', '摘要 🔐')).toMatch(/^[0-9a-f]{64}$/);
    expect(() => computeHash('sha3-256', 'x')).toThrow(CryptoError);
  });

  it('文件字节可以直接计算摘要，结果与文本编码一致', () => {
    const bytes = new TextEncoder().encode('file hash abc');
    expect(computeHashBytes('md5', bytes)).toBe('a6ac6d1a02a365fd16a09ef88884dcfe');
    expect(computeHashBytes('sha256', bytes)).toBe(
      'e7471ecd90d42bcc711bfde00139d4a55e3228bb4fb713a92286e491094aa71b',
    );
  });
});
