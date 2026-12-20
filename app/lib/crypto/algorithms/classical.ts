import { base64Decode, base64Encode, bytesToUtf8, hexDecode, hexEncode, utf8ToBytes } from '../bytes';
import { CryptoError } from '../errors';
import type { CipherAlgorithm } from '../types';

function requireTextKey(key: string, message: string): string {
  const trimmed = key.trim();

  if (trimmed.length === 0) {
    throw new CryptoError(message);
  }

  return trimmed;
}

function shiftAsciiLetter(character: string, shift: number): string {
  const code = character.charCodeAt(0);

  if (code >= 65 && code <= 90) {
    return String.fromCharCode((((code - 65 + shift) % 26) + 26) % 26 + 65);
  }

  if (code >= 97 && code <= 122) {
    return String.fromCharCode((((code - 97 + shift) % 26) + 26) % 26 + 97);
  }

  return character;
}

function transformLetters(text: string, transform: (character: string) => string): string {
  return Array.from(text).map(transform).join('');
}

function parseCaesarShift(key: string): number {
  const trimmed = requireTextKey(key, '请输入 1-25 之间的位移量，例如 3');

  if (!/^\d+$/.test(trimmed)) {
    throw new CryptoError('位移量必须是 1-25 之间的整数');
  }

  const shift = Number.parseInt(trimmed, 10);

  if (shift < 1 || shift > 25) {
    throw new CryptoError('位移量必须是 1-25 之间的整数');
  }

  return shift;
}

function caesarEncrypt(text: string, shift: number): string {
  return transformLetters(text, (character) => shiftAsciiLetter(character, shift));
}

function caesarDecrypt(text: string, shift: number): string {
  return caesarEncrypt(text, 26 - shift);
}

function textBytesAdapter(
  encryptText: (plain: string, key: string) => string,
  decryptText: (cipher: string, key: string) => string,
) {
  return {
    encryptBytes(plain: Uint8Array, key: string): Uint8Array {
      return utf8ToBytes(encryptText(bytesToUtf8(plain), key));
    },
    decryptBytes(cipher: Uint8Array, key: string): Uint8Array {
      return utf8ToBytes(decryptText(bytesToUtf8(cipher), key));
    },
  };
}

export const caesar: CipherAlgorithm = {
  id: 'caesar',
  name: '凯撒密码',
  category: 'classical',
  secure: false,
  securityNote: '不安全：古典替换密码，仅有 25 种位移，可通过穷举或频率分析瞬间破解。',
  description: '将英文字母在字母表中循环移动固定位数，保留大小写和其它字符。',
  keyRequired: true,
  keyPlaceholder: '位移量（1-25，例如 3）',
  textMode: true,
  fileMode: false,
  encryptText(plain, key) {
    return caesarEncrypt(plain, parseCaesarShift(key));
  },
  decryptText(cipher, key) {
    return caesarDecrypt(cipher, parseCaesarShift(key));
  },
  ...textBytesAdapter(
    (plain, key) => caesarEncrypt(plain, parseCaesarShift(key)),
    (cipher, key) => caesarDecrypt(cipher, parseCaesarShift(key)),
  ),
};

export const rot13: CipherAlgorithm = {
  id: 'rot13',
  name: 'ROT13',
  category: 'classical',
  secure: false,
  securityNote: '不安全：ROT13 是固定的 13 位凯撒位移，不需要密钥，任何人都能直接还原。',
  description: '自反的字母替换：加密和解密执行相同的操作。',
  keyRequired: false,
  textMode: true,
  fileMode: false,
  encryptText(plain) {
    return caesarEncrypt(plain, 13);
  },
  decryptText(cipher) {
    return caesarEncrypt(cipher, 13);
  },
  ...textBytesAdapter(
    (plain) => caesarEncrypt(plain, 13),
    (cipher) => caesarEncrypt(cipher, 13),
  ),
};

export const atbash: CipherAlgorithm = {
  id: 'atbash',
  name: '埃特巴什（Atbash）',
  category: 'classical',
  secure: false,
  securityNote: '不安全：固定字母表反转替换，不需要密钥，不提供任何机密性。',
  description: 'A↔Z、B↔Y 的古典替换密码。',
  keyRequired: false,
  textMode: true,
  fileMode: false,
  encryptText(plain) {
    return transformLetters(plain, (character) => {
      const code = character.charCodeAt(0);

      if (code >= 65 && code <= 90) {
        return String.fromCharCode(90 - (code - 65));
      }

      if (code >= 97 && code <= 122) {
        return String.fromCharCode(122 - (code - 97));
      }

      return character;
    });
  },
  decryptText(cipher) {
    return atbash.encryptText!(cipher, '');
  },
  ...textBytesAdapter(
    (plain) => atbash.encryptText!(plain, ''),
    (cipher) => atbash.encryptText!(cipher, ''),
  ),
};

function parseVigenereKey(key: string): number[] {
  const letters = requireTextKey(key, '请输入维吉尼亚密钥（至少一个英文字母）')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');

  if (letters.length === 0) {
    throw new CryptoError('维吉尼亚密钥至少需要包含一个英文字母');
  }

  return Array.from(letters).map((letter) => letter.charCodeAt(0) - 65);
}

function vigenereTransform(text: string, shifts: number[], direction: 1 | -1): string {
  let keyIndex = 0;

  return transformLetters(text, (character) => {
    const code = character.charCodeAt(0);
    const isUpper = code >= 65 && code <= 90;
    const isLower = code >= 97 && code <= 122;

    if (!isUpper && !isLower) {
      return character;
    }

    const base = isUpper ? 65 : 97;
    const shift = shifts[keyIndex % shifts.length] * direction;
    keyIndex++;

    return String.fromCharCode((((code - base + shift) % 26) + 26) % 26 + base);
  });
}

export const vigenere: CipherAlgorithm = {
  id: 'vigenere',
  name: '维吉尼亚密码',
  category: 'classical',
  secure: false,
  securityNote: '不安全：多表替换古典密码，可通过重合指数与频率分析破解，仅适合教学和谜题。',
  description: '使用关键词对不同位置的字母施加不同的凯撒位移。',
  keyRequired: true,
  keyPlaceholder: '请输入英文字母密钥，例如 LEMON',
  textMode: true,
  fileMode: false,
  encryptText(plain, key) {
    return vigenereTransform(plain, parseVigenereKey(key), 1);
  },
  decryptText(cipher, key) {
    return vigenereTransform(cipher, parseVigenereKey(key), -1);
  },
  ...textBytesAdapter(
    (plain, key) => vigenereTransform(plain, parseVigenereKey(key), 1),
    (cipher, key) => vigenereTransform(cipher, parseVigenereKey(key), -1),
  ),
};

export const base64: CipherAlgorithm = {
  id: 'base64',
  name: 'Base64 编码',
  category: 'encoding',
  secure: false,
  securityNote: '不安全：Base64 只是编码而非加密，任何人都能直接还原，绝不能用于保护机密数据。',
  description: '把字节编码为可打印的 ASCII 文本，常用于传输和嵌入数据。',
  keyRequired: false,
  textMode: true,
  fileMode: true,
  encryptText(plain) {
    return base64Encode(utf8ToBytes(plain));
  },
  decryptText(cipher) {
    return bytesToUtf8(base64Decode(cipher));
  },
  encryptBytes(plain) {
    return utf8ToBytes(base64Encode(plain));
  },
  decryptBytes(cipher) {
    return base64Decode(bytesToUtf8(cipher));
  },
};

export const hex: CipherAlgorithm = {
  id: 'hex',
  name: 'Hex 十六进制编码',
  category: 'encoding',
  secure: false,
  securityNote: '不安全：十六进制只是编码而非加密，任何人都能直接还原，绝不能用于保护机密数据。',
  description: '把每个字节表示为两位十六进制字符。',
  keyRequired: false,
  textMode: true,
  fileMode: true,
  encryptText(plain) {
    return hexEncode(utf8ToBytes(plain));
  },
  decryptText(cipher) {
    return bytesToUtf8(hexDecode(cipher));
  },
  encryptBytes(plain) {
    return utf8ToBytes(hexEncode(plain));
  },
  decryptBytes(cipher) {
    return hexDecode(bytesToUtf8(cipher));
  },
};
