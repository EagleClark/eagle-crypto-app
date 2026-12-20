import { CryptoError } from '../crypto/errors';
import { isTauriRuntime } from '../platform/fileIo';
import { normalizeSignatureKey } from '../crypto/keyFormats';
import {
  generateSignatureKeyPairAsync,
  signMessageAsync,
  verifyMessageAsync,
  type SignatureKeyPair,
} from './index';

async function invokeSignature<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');

  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw new CryptoError(
      typeof error === 'string'
        ? error
        : (error instanceof Error ? error.message : '签名命令执行失败'),
    );
  }
}

export async function generateSignatureKeyPairRuntime(algorithmId: string): Promise<SignatureKeyPair> {
  if (isTauriRuntime()) {
    return invokeSignature<SignatureKeyPair>('signature_generate_keypair', { algorithmId });
  }

  return generateSignatureKeyPairAsync(algorithmId);
}

export async function signMessageRuntime(
  algorithmId: string,
  privateKey: string,
  message: string,
): Promise<string> {
  const normalizedKey = normalizeSignatureKey(algorithmId, 'private', privateKey);

  if (isTauriRuntime()) {
    return invokeSignature<string>('signature_sign', {
      algorithmId,
      privateKey: normalizedKey,
      message,
    });
  }

  return signMessageAsync(algorithmId, normalizedKey, message);
}

export async function verifyMessageRuntime(
  algorithmId: string,
  publicKey: string,
  message: string,
  signature: string,
): Promise<boolean> {
  const normalizedKey = normalizeSignatureKey(algorithmId, 'public', publicKey);

  if (isTauriRuntime()) {
    return invokeSignature<boolean>('signature_verify', {
      algorithmId,
      publicKey: normalizedKey,
      message,
      signature,
    });
  }

  return verifyMessageAsync(algorithmId, normalizedKey, message, signature);
}
