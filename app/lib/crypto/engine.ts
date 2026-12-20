import { base64Decode, base64Encode, bytesToUtf8, concatBytes, utf8ToBytes } from './bytes';
import { CryptoError } from './errors';
import { getAlgorithm, getAlgorithmMeta, listAlgorithmMeta } from './registry';
import type { AlgorithmMeta, CipherAlgorithm } from './types';

const ENVELOPE_MAGIC = new Uint8Array([0x45, 0x43, 0x32]); // "EC2"

export interface Envelope {
  algorithmId: string;
  payload: Uint8Array;
}

export function encodeEnvelope(algorithmId: string, payload: Uint8Array): Uint8Array {
  const idBytes = utf8ToBytes(algorithmId);

  if (idBytes.length > 255) {
    throw new CryptoError('算法标识过长');
  }

  return concatBytes(ENVELOPE_MAGIC, new Uint8Array([idBytes.length]), idBytes, payload);
}

export function decodeEnvelope(data: Uint8Array): Envelope | null {
  if (data.length < 4) {
    return null;
  }

  for (let index = 0; index < ENVELOPE_MAGIC.length; index++) {
    if (data[index] !== ENVELOPE_MAGIC[index]) {
      return null;
    }
  }

  const idLength = data[3];

  if (data.length < 4 + idLength) {
    return null;
  }

  let algorithmId: string;

  try {
    algorithmId = bytesToUtf8(data.slice(4, 4 + idLength));
  } catch {
    return null;
  }

  return {
    algorithmId,
    payload: data.slice(4 + idLength),
  };
}

function validateKey(algorithm: CipherAlgorithm, key: string) {
  if (algorithm.keyRequired && key.length === 0) {
    throw new CryptoError(`算法 ${algorithm.name} 需要输入密钥`);
  }
}

function algorithmMismatch(actualAlgorithmId: string): CryptoError {
  let actualName = actualAlgorithmId;

  try {
    actualName = getAlgorithmMeta(actualAlgorithmId).name;
  } catch {
    // 保留原始 id 作为提示
  }

  return new CryptoError(`密文使用的算法是「${actualName}」，请在算法列表中选择对应算法`);
}

function rethrowAsCryptoError(error: unknown, fallbackMessage: string): never {
  if (error instanceof CryptoError) {
    throw error;
  }

  throw new CryptoError(fallbackMessage);
}

/** 加密任意字节（文本、文件等），返回值包含算法标识封装。旧版兼容格式除外。 */
export function encryptBytes(algorithmId: string, plain: Uint8Array, key: string): Uint8Array {
  const algorithm = getAlgorithm(algorithmId);

  if (!algorithm.fileMode) {
    throw new CryptoError(`算法 ${algorithm.name} 仅支持文本加解密`);
  }

  validateKey(algorithm, key);

  try {
    const payload = algorithm.encryptBytes(plain, key);

    return algorithm.rawFormat ? payload : encodeEnvelope(algorithm.id, payload);
  } catch (error) {
    rethrowAsCryptoError(error, '加密失败');
  }
}

/** 解密任意字节。 */
export function decryptBytes(algorithmId: string, cipher: Uint8Array, key: string): Uint8Array {
  const algorithm = getAlgorithm(algorithmId);

  if (!algorithm.fileMode) {
    throw new CryptoError(`算法 ${algorithm.name} 仅支持文本加解密`);
  }

  validateKey(algorithm, key);

  try {
    const envelope = decodeEnvelope(cipher);

    if (algorithm.rawFormat) {
      if (envelope) {
        if (envelope.algorithmId !== algorithm.id) {
          throw algorithmMismatch(envelope.algorithmId);
        }

        return algorithm.decryptBytes(envelope.payload, key);
      }

      return algorithm.decryptBytes(cipher, key);
    }

    if (!envelope) {
      throw new CryptoError('密文格式无效：不是本应用生成的密文，或文件已损坏');
    }

    if (envelope.algorithmId !== algorithm.id) {
      throw algorithmMismatch(envelope.algorithmId);
    }

    return algorithm.decryptBytes(envelope.payload, key);
  } catch (error) {
    rethrowAsCryptoError(error, '解密失败：密钥错误或密文已损坏');
  }
}

/** 加密文本，返回可复制、可粘贴的字符串。 */
export function encryptText(algorithmId: string, plain: string, key: string): string {
  const algorithm = getAlgorithm(algorithmId);

  if (!algorithm.textMode) {
    throw new CryptoError(`算法 ${algorithm.name} 仅支持文件加解密`);
  }

  validateKey(algorithm, key);

  try {
    if (algorithm.encryptText) {
      return algorithm.encryptText(plain, key);
    }

    const payload = algorithm.encryptBytes(utf8ToBytes(plain), key);

    return base64Encode(encodeEnvelope(algorithm.id, payload));
  } catch (error) {
    rethrowAsCryptoError(error, '加密失败');
  }
}

/** 解密文本。 */
export function decryptText(algorithmId: string, cipher: string, key: string): string {
  const algorithm = getAlgorithm(algorithmId);

  if (!algorithm.textMode) {
    throw new CryptoError(`算法 ${algorithm.name} 仅支持文件加解密`);
  }

  validateKey(algorithm, key);

  try {
    if (algorithm.decryptText) {
      return algorithm.decryptText(cipher, key);
    }

    let envelope: Envelope | null;

    try {
      envelope = decodeEnvelope(base64Decode(cipher.trim()));
    } catch (error) {
      if (error instanceof CryptoError && error.message === '不是有效的 Base64 文本') {
        throw new CryptoError('密文不是有效的 Base64 文本');
      }

      throw error;
    }

    if (!envelope) {
      throw new CryptoError('密文格式无效：不是本应用生成的密文，或内容已损坏');
    }

    if (envelope.algorithmId !== algorithm.id) {
      throw algorithmMismatch(envelope.algorithmId);
    }

    return bytesToUtf8(algorithm.decryptBytes(envelope.payload, key));
  } catch (error) {
    rethrowAsCryptoError(error, '解密失败：密钥错误或密文已损坏');
  }
}

export function isSecureAlgorithm(algorithmId: string): boolean {
  return getAlgorithm(algorithmId).secure;
}

export function getAlgorithms(filter?: { textMode?: boolean; fileMode?: boolean }): AlgorithmMeta[] {
  return listAlgorithmMeta(filter);
}

/** 从密文内容中识别算法（文本需为 Base64 封装或原始文本算法结果无法识别）。 */
export function detectAlgorithm(cipher: Uint8Array): AlgorithmMeta | null {
  const envelope = decodeEnvelope(cipher);

  if (!envelope) {
    return null;
  }

  try {
    return getAlgorithmMeta(envelope.algorithmId);
  } catch {
    return null;
  }
}
