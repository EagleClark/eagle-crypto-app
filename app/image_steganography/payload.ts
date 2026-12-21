import { bytesToUtf8, utf8ToBytes } from '../lib/crypto/bytes';
import { CryptoError } from '../lib/crypto/errors';

export type ImagePayloadType = 'text' | 'image' | 'file';

export interface ImagePayload {
  type: ImagePayloadType;
  name: string;
  mime: string;
  data: Uint8Array;
}

export const IMAGE_PAYLOAD_MAGIC = new Uint8Array([0x45, 0x43, 0x50, 0x31]); // ECP1
export const IMAGE_PAYLOAD_ENCRYPTION_ALGORITHM = 'aes-256-gcm';
/** EC2 封装头 + AES-256-GCM 的 salt / nonce / 认证标签固定开销。 */
export const IMAGE_PAYLOAD_ENCRYPTION_OVERHEAD = 59;

const FIXED_HEADER_SIZE = 13;
const CHECKSUM_SIZE = 4;
const TYPE_CODES: Record<ImagePayloadType, number> = {
  text: 1,
  image: 2,
  file: 3,
};
const TYPES_BY_CODE: Record<number, ImagePayloadType> = {
  1: 'text',
  2: 'image',
  3: 'file',
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);

  for (let index = 0; index < 256; index++) {
    let value = index;

    for (let bit = 0; bit < 8; bit++) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }

    table[index] = value >>> 0;
  }

  return table;
})();

export function crc32(data: Uint8Array): number {
  let value = 0xffffffff;

  for (const byte of data) {
    value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  }

  return (value ^ 0xffffffff) >>> 0;
}

export function getImagePayloadSize(name: string, mime: string, dataLength: number): number {
  return FIXED_HEADER_SIZE + utf8ToBytes(name).length + utf8ToBytes(mime).length + dataLength + CHECKSUM_SIZE;
}

export function getEncryptedImagePayloadSize(payloadSize: number): number {
  return payloadSize + IMAGE_PAYLOAD_ENCRYPTION_OVERHEAD;
}

export function encodeImagePayload(payload: ImagePayload): Uint8Array {
  const name = utf8ToBytes(payload.name);
  const mime = utf8ToBytes(payload.mime);
  const typeCode = TYPE_CODES[payload.type];

  if (!typeCode) {
    throw new CryptoError('未知的隐藏内容类型');
  }

  if (name.length > 0xffff) {
    throw new CryptoError('文件名过长');
  }

  if (mime.length > 0xffff) {
    throw new CryptoError('文件类型说明过长');
  }

  if (payload.data.length > 0xffffffff) {
    throw new CryptoError('隐藏内容过大');
  }

  const result = new Uint8Array(FIXED_HEADER_SIZE + name.length + mime.length + payload.data.length + CHECKSUM_SIZE);
  result.set(IMAGE_PAYLOAD_MAGIC, 0);
  result[4] = typeCode;
  result[5] = (name.length >> 8) & 0xff;
  result[6] = name.length & 0xff;
  result[7] = (mime.length >> 8) & 0xff;
  result[8] = mime.length & 0xff;
  result[9] = (payload.data.length >>> 24) & 0xff;
  result[10] = (payload.data.length >>> 16) & 0xff;
  result[11] = (payload.data.length >>> 8) & 0xff;
  result[12] = payload.data.length & 0xff;

  let offset = 13;
  result.set(name, offset);
  offset += name.length;
  result.set(mime, offset);
  offset += mime.length;
  result.set(payload.data, offset);
  offset += payload.data.length;

  const checksum = crc32(result.subarray(0, offset));
  result[offset] = (checksum >>> 24) & 0xff;
  result[offset + 1] = (checksum >>> 16) & 0xff;
  result[offset + 2] = (checksum >>> 8) & 0xff;
  result[offset + 3] = checksum & 0xff;

  return result;
}

export function decodeImagePayload(bytes: Uint8Array): ImagePayload | null {
  if (bytes.length < FIXED_HEADER_SIZE + CHECKSUM_SIZE) {
    return null;
  }

  for (let index = 0; index < IMAGE_PAYLOAD_MAGIC.length; index++) {
    if (bytes[index] !== IMAGE_PAYLOAD_MAGIC[index]) {
      return null;
    }
  }

  const type = TYPES_BY_CODE[bytes[4]];
  const nameLength = (bytes[5] << 8) | bytes[6];
  const mimeLength = (bytes[7] << 8) | bytes[8];
  const dataLength = (
    ((bytes[9] << 24) >>> 0)
    | (bytes[10] << 16)
    | (bytes[11] << 8)
    | bytes[12]
  ) >>> 0;
  const expectedLength = FIXED_HEADER_SIZE + nameLength + mimeLength + dataLength + CHECKSUM_SIZE;

  if (!type || bytes.length !== expectedLength) {
    return null;
  }

  const checksumOffset = bytes.length - CHECKSUM_SIZE;
  const storedChecksum = (
    ((bytes[checksumOffset] << 24) >>> 0)
    | (bytes[checksumOffset + 1] << 16)
    | (bytes[checksumOffset + 2] << 8)
    | bytes[checksumOffset + 3]
  ) >>> 0;

  if (crc32(bytes.subarray(0, checksumOffset)) !== storedChecksum) {
    return null;
  }

  const nameOffset = FIXED_HEADER_SIZE;
  const mimeOffset = nameOffset + nameLength;
  const dataOffset = mimeOffset + mimeLength;

  try {
    return {
      type,
      name: bytesToUtf8(bytes.slice(nameOffset, mimeOffset)),
      mime: bytesToUtf8(bytes.slice(mimeOffset, dataOffset)),
      data: bytes.slice(dataOffset, checksumOffset),
    };
  } catch {
    return null;
  }
}
