import { ZERO_WIDTH_CHAR } from '../constant';

const [ZWSP, ZWNJ, ZWJ, LRM, RLM, BOM] = ZERO_WIDTH_CHAR;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

const V2_PATTERN = new RegExp(`${BOM}([${LRM}${RLM}]*)${BOM}`);

/**
 * 新版文本隐写格式：
 * U+FEFF + 以 U+200E(0)/U+200F(1) 表示的 UTF-8 字节位流 + U+FEFF。
 * 与旧版的 U+200B/200C/200D 编码不会冲突，可安全表示任意文本（包括零宽字符本身）。
 */
export function encodeHiddenPayload(secret: string): string {
  const bytes = encoder.encode(secret);
  let bits = '';

  for (const byte of bytes) {
    for (let shift = 7; shift >= 0; shift--) {
      bits += (byte >> shift) & 1 ? RLM : LRM;
    }
  }

  return `${BOM}${bits}${BOM}`;
}

export function embedHiddenText(carrier: string, secret: string): string {
  const hidden = encodeHiddenPayload(secret);

  if (carrier.length === 0) {
    return hidden;
  }

  // 插入到第一个可见字符之后（按码点切分，避免拆开 emoji / 代理对）。
  const characters = Array.from(carrier);
  characters.splice(1, 0, hidden);

  return characters.join('');
}

function decodeBits(bits: string): string | null {
  if (bits.length % 8 !== 0) {
    return null;
  }

  if (bits.length === 0) {
    return '';
  }

  const bytes = new Uint8Array(bits.length / 8);

  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Number.parseInt(bits.slice(index * 8, index * 8 + 8), 2);
  }

  try {
    return decoder.decode(bytes);
  } catch {
    return null;
  }
}

function extractV2(stegoText: string): string | null {
  const match = V2_PATTERN.exec(stegoText);

  if (!match) {
    return null;
  }

  const bits = Array.from(match[1])
    .map((character) => (character === RLM ? '1' : character === LRM ? '0' : ''))
    .join('');

  return decodeBits(bits);
}

/** 兼容旧版 v0.3 文本隐写格式（U+200B 分隔、U+200C=1、U+200D=0）。 */
function extractLegacy(stegoText: string): string | null {
  const segments = stegoText.split(ZWSP);
  const decoded: string[] = [];
  let foundBits = false;

  for (const segment of segments) {
    let bits = '';

    for (const character of Array.from(segment)) {
      if (character === ZWNJ) {
        bits += '1';
      } else if (character === ZWJ) {
        bits += '0';
      }
    }

    if (bits.length === 0) {
      continue;
    }

    foundBits = true;
    const codePoint = Number.parseInt(bits, 2);

    if (!Number.isFinite(codePoint) || codePoint > 0x10ffff) {
      return null;
    }

    try {
      decoded.push(String.fromCodePoint(codePoint));
    } catch {
      return null;
    }
  }

  return foundBits ? decoded.join('') : null;
}

export interface ExtractResult {
  text: string | null;
  format: 'v2' | 'legacy' | null;
}

export function extractHiddenText(stegoText: string): ExtractResult {
  const v2 = extractV2(stegoText);

  if (v2 !== null) {
    return { text: v2, format: 'v2' };
  }

  const legacy = extractLegacy(stegoText);

  if (legacy !== null) {
    return { text: legacy, format: 'legacy' };
  }

  return { text: null, format: null };
}

/** 去掉所有零宽字符，便于展示或校验可见文本。 */
export function stripZeroWidth(text: string): string {
  const pattern = new RegExp(`[${ZERO_WIDTH_CHAR.join('')}]`, 'g');

  return text.replace(pattern, '');
}

/**
 * 敏感词绕过：在每个可见字符（按 Unicode 码点）后插入一个随机的零宽字符。
 * 仅用于演示，不是安全的加密手段。
 */
export function insertZeroWidthChars(text: string, random: () => number = Math.random): string {
  const characters = Array.from(text);

  return characters
    .map((character, index) => {
      if (index === characters.length - 1) {
        return character;
      }

      return `${character}${ZERO_WIDTH_CHAR[random() <= 0.5 ? 1 : 2]}`;
    })
    .join('');
}
