import {
  base64Decode,
  base64Encode,
  bytesToUtf8,
  hexDecode,
  hexEncode,
  utf8ToBytes,
} from '../crypto/bytes';
import { CryptoError } from '../crypto/errors';

export type EncodingId = 'base64' | 'hex' | 'url';

export interface EncodingMeta {
  id: EncodingId;
  name: string;
  description: string;
  text: boolean;
  file: boolean;
}

export const ENCODINGS: readonly EncodingMeta[] = [
  {
    id: 'base64',
    name: 'Base64',
    description: '将任意字节编码为可打印 ASCII 文本，支持文本与文件。',
    text: true,
    file: true,
  },
  {
    id: 'hex',
    name: '十六进制（Hex）',
    description: '将每个字节表示为两位十六进制字符，支持文本与文件。',
    text: true,
    file: true,
  },
  {
    id: 'url',
    name: 'URL 编码',
    description: '对 URL 中的特殊字符进行百分号编码（encodeURIComponent），仅支持文本。',
    text: true,
    file: false,
  },
];

export function getEncoding(encodingId: string): EncodingMeta {
  const encoding = ENCODINGS.find((item) => item.id === encodingId);

  if (!encoding) {
    throw new CryptoError(`未知的编码方式：${encodingId}`);
  }

  return encoding;
}

export function encodeText(encodingId: string, text: string): string {
  const encoding = getEncoding(encodingId);

  switch (encoding.id) {
    case 'base64':
      return base64Encode(utf8ToBytes(text));
    case 'hex':
      return hexEncode(utf8ToBytes(text));
    case 'url':
      return encodeURIComponent(text);
  }
}

export function decodeText(encodingId: string, text: string): string {
  const encoding = getEncoding(encodingId);

  switch (encoding.id) {
    case 'base64':
      return bytesToUtf8(base64Decode(text));
    case 'hex':
      return bytesToUtf8(hexDecode(text));
    case 'url':
      try {
        return decodeURIComponent(text);
      } catch {
        throw new CryptoError('不是有效的 URL 编码文本');
      }
  }
}

export function encodeBytes(encodingId: string, bytes: Uint8Array): Uint8Array {
  const encoding = getEncoding(encodingId);

  if (!encoding.file) {
    throw new CryptoError(`${encoding.name} 仅支持文本编码`);
  }

  switch (encoding.id) {
    case 'base64':
      return utf8ToBytes(base64Encode(bytes));
    case 'hex':
      return utf8ToBytes(hexEncode(bytes));
    default:
      throw new CryptoError(`${encoding.name} 仅支持文本编码`);
  }
}

export function decodeBytes(encodingId: string, bytes: Uint8Array): Uint8Array {
  const encoding = getEncoding(encodingId);

  if (!encoding.file) {
    throw new CryptoError(`${encoding.name} 仅支持文本编码`);
  }

  const text = bytesToUtf8(bytes).trim();

  switch (encoding.id) {
    case 'base64':
      return base64Decode(text);
    case 'hex':
      return hexDecode(text);
    default:
      throw new CryptoError(`${encoding.name} 仅支持文本编码`);
  }
}
