import { CryptoError } from './errors';

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP: Record<string, number> = {};

for (let index = 0; index < BASE64_ALPHABET.length; index++) {
  BASE64_LOOKUP[BASE64_ALPHABET[index]] = index;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

export function utf8ToBytes(text: string): Uint8Array {
  return textEncoder.encode(text);
}

export function bytesToUtf8(bytes: Uint8Array): string {
  try {
    return textDecoder.decode(bytes);
  } catch {
    throw new CryptoError('解密结果不是有效的 UTF-8 文本');
  }
}

export function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const totalLength = arrays.reduce((total, item) => total + item.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;

  for (const item of arrays) {
    result.set(item, offset);
    offset += item.length;
  }

  return result;
}

export function base64Encode(bytes: Uint8Array): string {
  let result = '';

  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = bytes[index + 1];
    const third = bytes[index + 2];

    result += BASE64_ALPHABET[first >> 2];
    result += BASE64_ALPHABET[((first & 0b11) << 4) | ((second ?? 0) >> 4)];

    if (second === undefined) {
      result += '==';
    } else {
      result += BASE64_ALPHABET[((second & 0b1111) << 2) | ((third ?? 0) >> 6)];
      result += third === undefined ? '=' : BASE64_ALPHABET[third & 0b111111];
    }
  }

  return result;
}

export function base64Decode(input: string): Uint8Array {
  const clean = input.replace(/\s+/g, '');

  if (clean.length === 0) {
    return new Uint8Array(0);
  }

  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) {
    throw new CryptoError('不是有效的 Base64 文本');
  }

  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const bodyLength = clean.length - padding;

  if (bodyLength % 4 === 1) {
    throw new CryptoError('不是有效的 Base64 文本');
  }

  if (padding > 0 && clean.length % 4 !== 0) {
    throw new CryptoError('不是有效的 Base64 文本');
  }

  const result = new Uint8Array(Math.floor((bodyLength * 6) / 8));
  let buffer = 0;
  let bits = 0;
  let resultIndex = 0;

  for (let index = 0; index < bodyLength; index++) {
    const value = BASE64_LOOKUP[clean[index]];

    if (value === undefined) {
      throw new CryptoError('不是有效的 Base64 文本');
    }

    buffer = (buffer << 6) | value;
    bits += 6;

    if (bits >= 8) {
      bits -= 8;
      result[resultIndex++] = (buffer >> bits) & 0xff;
      buffer &= bits > 0 ? (1 << bits) - 1 : 0;
    }
  }

  return result;
}

export function hexEncode(bytes: Uint8Array): string {
  let result = '';

  for (const byte of bytes) {
    result += byte.toString(16).padStart(2, '0');
  }

  return result;
}

export function hexDecode(input: string): Uint8Array {
  const clean = input.replace(/\s+/g, '');

  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new CryptoError('不是有效的十六进制文本');
  }

  const result = new Uint8Array(clean.length / 2);

  for (let index = 0; index < result.length; index++) {
    result[index] = Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16);
  }

  return result;
}

/** 常量时间比较，避免 MAC 比较过程泄露时序信息。 */
export function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) {
    return false;
  }

  let diff = 0;

  for (let index = 0; index < left.length; index++) {
    diff |= left[index] ^ right[index];
  }

  return diff === 0;
}
