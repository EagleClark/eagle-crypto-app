import { describe, expect, it } from 'vitest';
import { CryptoError, hexDecode, hexEncode } from '@/app/lib/crypto';
import {
  desDecryptBlock,
  desEncryptBlock,
  tripleDesDecryptBlock,
  tripleDesEncryptBlock,
} from '@/app/lib/crypto/des';
import { rc4Transform } from '@/app/lib/crypto/algorithms/modern';

describe('DES 基础分组运算', () => {
  it('符合经典 DES 测试向量', () => {
    const key = hexDecode('133457799bbcdff1');
    const plain = hexDecode('0123456789abcdef');

    const cipher = desEncryptBlock(plain, key);
    expect(hexEncode(cipher)).toBe('85e813540f0ab405');
    expect(desDecryptBlock(cipher, key)).toEqual(plain);
  });

  it('3DES 与手动 EDE 组合结果一致', () => {
    const key = hexDecode('0123456789abcdef23456789abcdef01456789abcdef0123');
    const plain = hexDecode('0123456789abcdef');
    const k1 = key.slice(0, 8);
    const k2 = key.slice(8, 16);
    const k3 = key.slice(16, 24);

    const manual = desEncryptBlock(
      desDecryptBlock(desEncryptBlock(plain, k1), k2),
      k3,
    );
    const cipher = tripleDesEncryptBlock(plain, key);

    expect(cipher).toEqual(manual);
    expect(tripleDesDecryptBlock(cipher, key)).toEqual(plain);
  });

  it('拒绝长度错误的密钥与分组', () => {
    expect(() => desEncryptBlock(new Uint8Array(7), new Uint8Array(8))).toThrow(CryptoError);
    expect(() => desEncryptBlock(new Uint8Array(8), new Uint8Array(7))).toThrow(CryptoError);
    expect(() => tripleDesEncryptBlock(new Uint8Array(8), new Uint8Array(16))).toThrow(CryptoError);
  });
});

describe('RC4 密钥流', () => {
  it('符合经典 RC4 测试向量', () => {
    const key = new TextEncoder().encode('Key');
    const plain = new TextEncoder().encode('Plaintext');
    expect(hexEncode(rc4Transform(key, plain))).toBe('bbf316e8d940af0ad3');
  });

  it('加解密执行相同变换并可还原', () => {
    const key = new TextEncoder().encode('secret');
    const plain = new TextEncoder().encode('RC4 roundtrip');
    const cipher = rc4Transform(key, plain);
    expect(Array.from(rc4Transform(key, cipher))).toEqual(Array.from(plain));
  });

  it('拒绝空密钥', () => {
    expect(() => rc4Transform(new Uint8Array(0), new Uint8Array([1]))).toThrow(CryptoError);
  });
});
