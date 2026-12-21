import { CryptoError } from './errors';
import { base64Decode, base64Encode, bytesToUtf8, utf8ToBytes } from './bytes';
import {
  decryptBytes,
  decryptText,
  encryptBytes,
  encryptText,
  decodeEnvelope,
  encodeEnvelope,
} from './engine';
import {
  decryptAsymmetricPayload,
  encryptAsymmetricPayload,
  generateAsymmetricKeyPair,
  isAsymmetricEncryptionAlgorithm,
} from './asymmetric';
import { getEncryptionAlgorithmMeta } from './catalog';
import { normalizeEncryptionKey } from './keyFormats';
import { isTauriRuntime } from '../platform/fileIo';

export interface FileProgressInfo {
  operationId: string;
  stage: string;
  progress: number;
  processed: number;
  total: number;
}

async function invokeCrypto<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');

  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw new CryptoError(
      typeof error === 'string'
        ? error
        : (error instanceof Error ? error.message : 'Rust 加密命令执行失败'),
    );
  }
}

function createFileOperationId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function invokeCryptoWithFileProgress<T>(
  command: string,
  args: Record<string, unknown>,
  onProgress?: (progress: FileProgressInfo) => void,
): Promise<T> {
  if (!onProgress) {
    return invokeCrypto<T>(command, args);
  }

  const operationId = createFileOperationId();
  const { listen } = await import('@tauri-apps/api/event');
  let unlisten: (() => void) | undefined;

  try {
    unlisten = await listen<FileProgressInfo>('crypto-file-progress', (event) => {
      if (event.payload.operationId === operationId) {
        onProgress(event.payload);
      }
    });

    return await invokeCrypto<T>(command, { ...args, operationId });
  } finally {
    unlisten?.();
  }
}

function algorithmMismatch(actualAlgorithmId: string): CryptoError {
  let name = actualAlgorithmId;

  try {
    name = getEncryptionAlgorithmMeta(actualAlgorithmId).name;
  } catch {
    // 保留原始 id
  }

  return new CryptoError(`密文使用的算法是「${name}」，请在算法列表中选择对应算法`);
}

function parseAsymmetricTextCipher(algorithmId: string, cipher: string): Uint8Array {
  let envelope;

  try {
    envelope = decodeEnvelope(base64Decode(cipher.trim()));
  } catch {
    throw new CryptoError('密文不是有效的 Base64 文本');
  }

  if (!envelope) {
    throw new CryptoError('密文格式无效：不是本应用生成的密文，或内容已损坏');
  }

  if (envelope.algorithmId !== algorithmId) {
    throw algorithmMismatch(envelope.algorithmId);
  }

  return envelope.payload;
}

export async function encryptTextRuntime(
  algorithmId: string,
  plain: string,
  key: string,
): Promise<string> {
  if (isAsymmetricEncryptionAlgorithm(algorithmId)) {
    const normalizedKey = normalizeEncryptionKey(algorithmId, 'public', key);

    if (isTauriRuntime()) {
      return invokeCrypto<string>('crypto_encrypt_text', { algorithmId, plain, key: normalizedKey });
    }

    const payload = await encryptAsymmetricPayload(algorithmId, utf8ToBytes(plain), normalizedKey);
    return base64Encode(encodeEnvelope(algorithmId, payload));
  }

  if (isTauriRuntime()) {
    return invokeCrypto<string>('crypto_encrypt_text', { algorithmId, plain, key });
  }

  return encryptText(algorithmId, plain, key);
}

export async function decryptTextRuntime(
  algorithmId: string,
  cipher: string,
  key: string,
): Promise<string> {
  if (isAsymmetricEncryptionAlgorithm(algorithmId)) {
    const normalizedKey = normalizeEncryptionKey(algorithmId, 'private', key);

    if (isTauriRuntime()) {
      return invokeCrypto<string>('crypto_decrypt_text', {
        algorithmId,
        cipher,
        key: normalizedKey,
      });
    }

    const payload = parseAsymmetricTextCipher(algorithmId, cipher);
    const plain = await decryptAsymmetricPayload(algorithmId, payload, normalizedKey);
    return bytesToUtf8(plain);
  }

  if (isTauriRuntime()) {
    return invokeCrypto<string>('crypto_decrypt_text', { algorithmId, cipher, key });
  }

  return decryptText(algorithmId, cipher, key);
}

export async function encryptBytesRuntime(
  algorithmId: string,
  plain: Uint8Array,
  key: string,
): Promise<Uint8Array> {
  if (isAsymmetricEncryptionAlgorithm(algorithmId)) {
    const normalizedKey = normalizeEncryptionKey(algorithmId, 'public', key);

    if (isTauriRuntime()) {
      const encoded = await invokeCrypto<string>('crypto_encrypt_bytes', {
        algorithmId,
        data: base64Encode(plain),
        key: normalizedKey,
      });
      return base64Decode(encoded);
    }

    const payload = await encryptAsymmetricPayload(algorithmId, plain, normalizedKey);
    return encodeEnvelope(algorithmId, payload);
  }

  if (isTauriRuntime()) {
    const encoded = await invokeCrypto<string>('crypto_encrypt_bytes', {
      algorithmId,
      data: base64Encode(plain),
      key,
    });
    return base64Decode(encoded);
  }

  return encryptBytes(algorithmId, plain, key);
}

export async function decryptBytesRuntime(
  algorithmId: string,
  cipher: Uint8Array,
  key: string,
): Promise<Uint8Array> {
  if (isAsymmetricEncryptionAlgorithm(algorithmId)) {
    const normalizedKey = normalizeEncryptionKey(algorithmId, 'private', key);

    if (isTauriRuntime()) {
      const encoded = await invokeCrypto<string>('crypto_decrypt_bytes', {
        algorithmId,
        data: base64Encode(cipher),
        key: normalizedKey,
      });
      return base64Decode(encoded);
    }

    const envelope = decodeEnvelope(cipher);

    if (!envelope) {
      throw new CryptoError('密文格式无效：不是本应用生成的密文，或文件已损坏');
    }

    if (envelope.algorithmId !== algorithmId) {
      throw algorithmMismatch(envelope.algorithmId);
    }

    return decryptAsymmetricPayload(algorithmId, envelope.payload, normalizedKey);
  }

  if (isTauriRuntime()) {
    const encoded = await invokeCrypto<string>('crypto_decrypt_bytes', {
      algorithmId,
      data: base64Encode(cipher),
      key,
    });
    return base64Decode(encoded);
  }

  return decryptBytes(algorithmId, cipher, key);
}

export async function encryptFileRuntime(
  algorithmId: string,
  key: string,
  inputPath: string,
  outputPath: string,
  onProgress?: (progress: FileProgressInfo) => void,
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new CryptoError('浏览器模式不支持按路径加密文件');
  }

  const normalizedKey = isAsymmetricEncryptionAlgorithm(algorithmId)
    ? normalizeEncryptionKey(algorithmId, 'public', key)
    : key;

  await invokeCryptoWithFileProgress<void>(
    'crypto_encrypt_file',
    {
      algorithmId,
      key: normalizedKey,
      inputPath,
      outputPath,
    },
    onProgress,
  );
}

export async function decryptFileRuntime(
  algorithmId: string,
  key: string,
  inputPath: string,
  outputPath: string,
  onProgress?: (progress: FileProgressInfo) => void,
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new CryptoError('浏览器模式不支持按路径解密文件');
  }

  const normalizedKey = isAsymmetricEncryptionAlgorithm(algorithmId)
    ? normalizeEncryptionKey(algorithmId, 'private', key)
    : key;

  await invokeCryptoWithFileProgress<void>(
    'crypto_decrypt_file',
    {
      algorithmId,
      key: normalizedKey,
      inputPath,
      outputPath,
    },
    onProgress,
  );
}

export async function generateEncryptionKeyPairRuntime(
  algorithmId: string,
): Promise<{ publicKey: string; privateKey: string }> {
  if (isTauriRuntime()) {
    return invokeCrypto<{ publicKey: string; privateKey: string }>('crypto_generate_keypair', {
      algorithmId,
    });
  }

  return generateAsymmetricKeyPair(algorithmId);
}
