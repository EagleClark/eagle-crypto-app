import { describe, expect, it } from 'vitest';
import {
  CryptoError,
  base64Decode,
  base64Encode,
  bytesToUtf8,
  concatBytes,
  constantTimeEqual,
  hexDecode,
  hexEncode,
  utf8ToBytes,
} from '@/app/lib/crypto';

describe('字节工具', () => {
  it('UTF-8 编解码支持中文与 emoji', () => {
    const text = 'Hello 世界 🔐';
    expect(bytesToUtf8(utf8ToBytes(text))).toBe(text);
  });

  it('非法 UTF-8 字节会给出明确错误', () => {
    expect(() => bytesToUtf8(new Uint8Array([0xff, 0xfe]))).toThrow(CryptoError);
    expect(() => bytesToUtf8(new Uint8Array([0xff, 0xfe]))).toThrow('不是有效的 UTF-8 文本');
  });

  it('Base64 编码与解码往返', () => {
    expect(base64Encode(utf8ToBytes('hello'))).toBe('aGVsbG8=');
    expect(bytesToUtf8(base64Decode('aGVsbG8='))).toBe('hello');

    const binary = new Uint8Array(Array.from({ length: 256 }, (_, index) => index));
    expect(base64Decode(base64Encode(binary))).toEqual(binary);
  });

  it('Base64 支持无填充、换行空白与空内容', () => {
    expect(bytesToUtf8(base64Decode('aGVsbG8'))).toBe('hello');
    expect(bytesToUtf8(base64Decode('aGVs\nbG8='))).toBe('hello');
    expect(base64Decode('   ')).toEqual(new Uint8Array(0));
    expect(base64Encode(new Uint8Array(0))).toBe('');
  });

  it.each(['not base64!', 'a', '=====', 'aGVsbG8==='])('拒绝非法 Base64：%s', (input) => {
    expect(() => base64Decode(input)).toThrow(CryptoError);
    expect(() => base64Decode(input)).toThrow('不是有效的 Base64 文本');
  });

  it('Hex 编码与解码往返，大小写均可解析', () => {
    expect(hexEncode(utf8ToBytes('hello'))).toBe('68656c6c6f');
    expect(bytesToUtf8(hexDecode('68656C6C6F'))).toBe('hello');

    const binary = new Uint8Array([0, 1, 127, 128, 255]);
    expect(hexDecode(hexEncode(binary))).toEqual(binary);
    expect(hexDecode('')).toEqual(new Uint8Array(0));
  });

  it.each(['abc', 'zz', '0x12', '12 3'])('拒绝非法 Hex：%s', (input) => {
    expect(() => hexDecode(input)).toThrow(CryptoError);
  });

  it('拼接字节并做常量时间比较', () => {
    expect(concatBytes(new Uint8Array([1, 2]), new Uint8Array([3]))).toEqual(new Uint8Array([1, 2, 3]));
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(constantTimeEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
  });
});
