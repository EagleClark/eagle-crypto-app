import { createCipheriv } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CryptoError,
  base64Decode,
  base64Encode,
  decryptBytes,
  decryptText,
  detectAlgorithm,
  encryptBytes,
  encryptText,
  getAlgorithmMeta,
  isSecureAlgorithm,
  listAlgorithmMeta,
  listInsecureAlgorithms,
  listSecureAlgorithms,
  utf8ToBytes,
} from '@/app/lib/crypto';
import { ZERO_WIDTH_CHAR } from '@/app/lib/constant';

const TEXT_SAMPLE = 'Hello, 世界! 🔐\n第二行 — Unicode ✓';
const BINARY_SAMPLE = new Uint8Array(Array.from({ length: 257 }, (_, index) => (index * 37) & 0xff));

function keyFor(algorithmId: string): string {
  switch (algorithmId) {
    case 'caesar':
      return '3';
    case 'vigenere':
      return 'LEMON';
    case 'rot13':
    case 'atbash':
    case 'base64':
    case 'hex':
      return '';
    default:
      return 'test-password-123';
  }
}

const textAlgorithms = listAlgorithmMeta({ textMode: true });
const fileAlgorithms = listAlgorithmMeta({ fileMode: true });
const secureIds = ['aes-256-gcm', 'xchacha20-poly1305', 'aes-256-cbc-hmac', 'sm4-cbc-hmac'];

describe('算法注册表与安全分级', () => {
  it('所有算法都有唯一 id、描述与安全说明', () => {
    const all = listAlgorithmMeta();
    expect(new Set(all.map((algorithm) => algorithm.id)).size).toBe(all.length);

    for (const algorithm of all) {
      expect(algorithm.name.length).toBeGreaterThan(0);
      expect(algorithm.description.length).toBeGreaterThan(0);
      expect(algorithm.securityNote.length).toBeGreaterThan(0);
      expect(algorithm.textMode || algorithm.fileMode).toBe(true);
    }
  });

  it('安全算法只有带认证的组合，且都标记为安全', () => {
    expect(listSecureAlgorithms().map((algorithm) => algorithm.id)).toEqual(secureIds);

    for (const algorithm of listSecureAlgorithms()) {
      expect(algorithm.secure).toBe(true);
      expect(algorithm.securityNote).toContain('推荐');
    }
  });

  it('不安全算法标记为不安全并说明原因', () => {
    const insecure = listInsecureAlgorithms();
    expect(insecure.length).toBeGreaterThan(8);
    expect(insecure.map((algorithm) => algorithm.id)).toEqual(
      expect.arrayContaining(['aes-256-cbc', 'aes-128-ecb', 'des-cbc', '3des-cbc', 'rc4', 'xor', 'caesar', 'base64', 'aes-cbc-legacy']),
    );

    for (const algorithm of insecure) {
      expect(algorithm.secure).toBe(false);
      expect(algorithm.securityNote).toContain('不安全');
    }
  });

  it('旧版兼容算法只支持文件且使用原始格式', () => {
    const legacy = getAlgorithmMeta('aes-cbc-legacy');
    expect(legacy.rawFormat).toBe(true);
    expect(legacy.fileMode).toBe(true);
    expect(legacy.textMode).toBe(false);
    expect(isSecureAlgorithm('aes-cbc-legacy')).toBe(false);
    expect(isSecureAlgorithm('aes-256-gcm')).toBe(true);
  });

  it('未知算法抛出 CryptoError', () => {
    expect(() => getAlgorithmMeta('does-not-exist')).toThrow(CryptoError);
    expect(() => encryptText('does-not-exist', 'hello', 'key')).toThrow('未知的算法');
  });
});

describe('文本加解密', () => {
  it.each(textAlgorithms.map((algorithm) => [algorithm.id]))('%s 往返一致', (algorithmId) => {
    const key = keyFor(algorithmId);
    const cipher = encryptText(algorithmId, TEXT_SAMPLE, key);

    expect(typeof cipher).toBe('string');
    expect(cipher.length).toBeGreaterThan(0);
    expect(cipher).not.toBe(TEXT_SAMPLE);
    expect(decryptText(algorithmId, cipher, key)).toBe(TEXT_SAMPLE);
  });

  it('Base64 / Hex 输出直观的编码结果', () => {
    expect(encryptText('base64', 'hello', '')).toBe('aGVsbG8=');
    expect(decryptText('base64', 'aGVsbG8=', '')).toBe('hello');
    expect(encryptText('hex', 'hello', '')).toBe('68656c6c6f');
    expect(decryptText('hex', '68656C6C6F', '')).toBe('hello');
  });

  it('古典密码符合经典示例', () => {
    expect(encryptText('caesar', 'abcXYZ', '3')).toBe('defABC');
    expect(decryptText('caesar', 'defABC', '3')).toBe('abcXYZ');
    expect(encryptText('rot13', 'Hello, World!', '')).toBe('Uryyb, Jbeyq!');
    expect(decryptText('rot13', 'Uryyb, Jbeyq!', '')).toBe('Hello, World!');
    expect(encryptText('atbash', 'Hello', '')).toBe('Svool');
    expect(decryptText('atbash', 'Svool', '')).toBe('Hello');
    expect(encryptText('vigenere', 'ATTACKATDAWN', 'LEMON')).toBe('LXFOPVEFRNHR');
    expect(decryptText('vigenere', 'LXFOPVEFRNHR', 'LEMON')).toBe('ATTACKATDAWN');
  });

  it('密码学算法每次加密产生不同密文（随机盐 / nonce）', () => {
    for (const algorithmId of ['aes-256-gcm', 'xchacha20-poly1305', 'aes-256-cbc-hmac', 'aes-256-cbc']) {
      const first = encryptText(algorithmId, 'same message', 'same key');
      const second = encryptText(algorithmId, 'same message', 'same key');
      expect(first).not.toBe(second);
    }
  });

  it('空口令被拒绝，免密钥算法可正常使用', () => {
    expect(() => encryptText('aes-256-gcm', 'hello', '')).toThrow('需要输入密钥');
    expect(() => decryptText('aes-256-gcm', 'aGVsbG8=', '')).toThrow('需要输入密钥');
    expect(encryptText('rot13', 'hello', '')).toBe('uryyb');
  });

  it('古典密码参数错误时给出明确错误', () => {
    expect(() => encryptText('caesar', 'abc', '0')).toThrow('位移量');
    expect(() => encryptText('caesar', 'abc', 'abc')).toThrow('位移量');
    expect(() => encryptText('vigenere', 'abc', '123')).toThrow('英文字母');
  });

  it('密文算法标识不匹配时提示应选择的算法', () => {
    const cipher = encryptText('aes-256-gcm', 'hello', 'secret');
    expect(() => decryptText('xchacha20-poly1305', cipher, 'secret')).toThrow(
      '密文使用的算法是「AES-256-GCM」',
    );
    expect(() => decryptBytes('aes-256-cbc', base64Decode(cipher), 'secret')).toThrow(
      '密文使用的算法是「AES-256-GCM」',
    );
  });

  it('格式无效的密文被拒绝', () => {
    expect(() => decryptText('aes-256-gcm', '这不是Base64', 'secret')).toThrow('Base64');
    expect(() => decryptText('aes-256-gcm', base64Encode(new Uint8Array([1, 2, 3, 4, 5])), 'secret')).toThrow(
      '密文格式无效',
    );
    expect(() => decryptBytes('aes-256-gcm', new Uint8Array([1, 2, 3]), 'secret')).toThrow('密文格式无效');
    expect(() => decryptBytes('aes-cbc-legacy', new Uint8Array(10), 'secret')).toThrow(CryptoError);
  });
});

describe('文件 / 二进制加解密', () => {
  it.each(fileAlgorithms.map((algorithm) => [algorithm.id]))('%s 二进制往返一致', (algorithmId) => {
    const key = keyFor(algorithmId);
    const cipher = encryptBytes(algorithmId, BINARY_SAMPLE, key);

    expect(cipher).toBeInstanceOf(Uint8Array);
    expect(cipher).not.toEqual(BINARY_SAMPLE);
    expect(decryptBytes(algorithmId, cipher, key)).toEqual(BINARY_SAMPLE);
  });

  it('空文件也可往返（旧版兼容格式保留 0 字节行为）', () => {
    for (const algorithmId of fileAlgorithms.map((algorithm) => algorithm.id)) {
      const key = keyFor(algorithmId);
      const cipher = encryptBytes(algorithmId, new Uint8Array(0), key);
      expect(decryptBytes(algorithmId, cipher, key)).toEqual(new Uint8Array(0));
    }
  });

  it('Base64 / Hex 也支持二进制文件内容', () => {
    for (const algorithmId of ['base64', 'hex']) {
      const cipher = encryptBytes(algorithmId, BINARY_SAMPLE, '');
      expect(decryptBytes(algorithmId, cipher, '')).toEqual(BINARY_SAMPLE);
    }
  });

  it('能识别封装中的算法', () => {
    const cipher = encryptBytes('aes-256-gcm', BINARY_SAMPLE, 'secret');
    expect(detectAlgorithm(cipher)?.id).toBe('aes-256-gcm');
    expect(detectAlgorithm(encryptBytes('aes-cbc-legacy', BINARY_SAMPLE, 'secret'))).toBeNull();
    expect(detectAlgorithm(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe('安全算法的完整性保护', () => {
  it.each(secureIds)('%s 拒绝错误口令与篡改密文', (algorithmId) => {
    const key = 'correct horse battery staple';
    const cipher = encryptText(algorithmId, TEXT_SAMPLE, key);

    expect(decryptText(algorithmId, cipher, key)).toBe(TEXT_SAMPLE);
    expect(() => decryptText(algorithmId, cipher, 'wrong password')).toThrow(CryptoError);

    const bytes = base64Decode(cipher);
    const tampered = new Uint8Array(bytes);
    tampered[tampered.length - 1] ^= 0x01;

    expect(() => decryptText(algorithmId, base64Encode(tampered), key)).toThrow(CryptoError);
  });
});

describe('旧版 v0.3 AES-CBC 文件兼容', () => {
  it('可解密旧版分块格式，加密结果与 Node OpenSSL 一致', () => {
    const plain = Buffer.from('legacy file content 旧版文件内容 '.repeat(60));
    const password = 'legacy-pass';
    const key = Buffer.alloc(32, '0');
    key.write(password, 0, 'utf8');
    const iv = key.subarray(0, 16);
    const chunks: Buffer[] = [];

    for (let offset = 0; offset < plain.length; offset += 512) {
      const chunk = plain.subarray(offset, offset + 512);
      const cipher = createCipheriv('aes-256-cbc', key, iv);
      chunks.push(Buffer.concat([cipher.update(chunk), cipher.final()]));
    }

    const legacyCipher = Buffer.concat(chunks);
    expect(legacyCipher.length % 16).toBe(0);
    expect(legacyCipher.length).toBeGreaterThan(528);

    expect(Buffer.from(decryptBytes('aes-cbc-legacy', new Uint8Array(legacyCipher), password))).toEqual(plain);
    expect(Buffer.from(encryptBytes('aes-cbc-legacy', new Uint8Array(plain), password))).toEqual(legacyCipher);
  });

  it('拒绝错误口令与损坏的旧版文件', () => {
    const plain = utf8ToBytes('legacy secret');
    const cipher = encryptBytes('aes-cbc-legacy', plain, 'legacy-pass');

    expect(() => decryptBytes('aes-cbc-legacy', cipher, 'wrong')).toThrow(CryptoError);
    expect(() => decryptBytes('aes-cbc-legacy', cipher.slice(0, cipher.length - 1), 'legacy-pass')).toThrow(
      '不是旧版 v0.3 加密文件',
    );
  });
});

describe('封装格式', () => {
  it('文本密文是 Base64 编码，包含 EC2 魔数与算法标识', () => {
    const cipher = encryptText('aes-256-gcm', 'hello', 'secret');
    const bytes = base64Decode(cipher);
    expect(new TextDecoder().decode(bytes.slice(0, 3))).toBe('EC2');
    expect(bytes[3]).toBe('aes-256-gcm'.length);
    expect(new TextDecoder().decode(bytes.slice(4, 4 + bytes[3]))).toBe('aes-256-gcm');
  });

  it('安全标记不会因为零宽字符产生歧义', () => {
    // 仅为确保 ZERO_WIDTH_CHAR 常量与新文本隐写格式保持区分
    expect(ZERO_WIDTH_CHAR[5]).toBe('\uFEFF');
  });
});
