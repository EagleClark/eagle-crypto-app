import { CryptoError } from './errors';
import { base64Decode, base64Encode } from './bytes';
import {
  decryptBytes,
  decryptText,
  encryptBytes,
  encryptText,
} from './engine';
import { isTauriRuntime } from '../platform/fileIo';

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

export async function encryptTextRuntime(
  algorithmId: string,
  plain: string,
  key: string,
): Promise<string> {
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
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new CryptoError('浏览器模式不支持按路径加密文件');
  }

  await invokeCrypto<void>('crypto_encrypt_file', {
    algorithmId,
    key,
    inputPath,
    outputPath,
  });
}

export async function decryptFileRuntime(
  algorithmId: string,
  key: string,
  inputPath: string,
  outputPath: string,
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new CryptoError('浏览器模式不支持按路径解密文件');
  }

  await invokeCrypto<void>('crypto_decrypt_file', {
    algorithmId,
    key,
    inputPath,
    outputPath,
  });
}
