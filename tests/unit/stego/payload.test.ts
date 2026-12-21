import { describe, expect, it } from 'vitest';
import { encryptBytes } from '@/app/lib/crypto';
import {
  IMAGE_PAYLOAD_ENCRYPTION_OVERHEAD,
  crc32,
  decodeImagePayload,
  encodeImagePayload,
  getEncryptedImagePayloadSize,
  getImagePayloadSize,
  type ImagePayload,
} from '@/app/image_steganography/payload';

const textPayload: ImagePayload = {
  type: 'text',
  name: 'secret.txt',
  mime: 'text/plain;charset=utf-8',
  data: new TextEncoder().encode('hidden payload 你好'),
};

describe('图片隐藏载荷容器', () => {
  it('CRC32 符合已知测试向量', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('文本、图片、文件三类载荷都可以编码并还原', () => {
    for (const type of ['text', 'image', 'file'] as const) {
      const payload: ImagePayload = {
        type,
        name: `${type}.bin`,
        mime: 'application/octet-stream',
        data: new Uint8Array([0, 1, 2, 3, 254, 255]),
      };
      const encoded = encodeImagePayload(payload);

      expect(encoded.length).toBe(getImagePayloadSize(payload.name, payload.mime, payload.data.length));
      expect(decodeImagePayload(encoded)).toEqual(payload);
    }
  });

  it('长度、魔数和校验和损坏时解析失败', () => {
    const encoded = encodeImagePayload(textPayload);

    const badMagic = encoded.slice();
    badMagic[0] ^= 0xff;
    expect(decodeImagePayload(badMagic)).toBeNull();

    const badChecksum = encoded.slice();
    badChecksum[badChecksum.length - 1] ^= 0xff;
    expect(decodeImagePayload(badChecksum)).toBeNull();

    expect(decodeImagePayload(encoded.slice(0, -1))).toBeNull();
  });

  it('加密后的载荷长度为原容器长度加固定开销', () => {
    const encoded = encodeImagePayload(textPayload);
    const encrypted = encryptBytes('aes-256-gcm', encoded, 'password');
    expect(encrypted.length).toBe(encoded.length + IMAGE_PAYLOAD_ENCRYPTION_OVERHEAD);
    expect(getEncryptedImagePayloadSize(encoded.length)).toBe(encrypted.length);
  });
});
