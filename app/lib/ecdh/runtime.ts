import { CryptoError } from '../crypto/errors';
import { isTauriRuntime } from '../platform/fileIo';
import {
  computeSharedSecret,
  generateEcdhKeyPair,
  normalizeEcdhKey,
  type EcdhKeyPair,
} from './index';

async function invokeEcdh<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');

  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw new CryptoError(
      typeof error === 'string'
        ? error
        : (error instanceof Error ? error.message : '密钥协商命令执行失败'),
    );
  }
}

export async function generateEcdhKeyPairRuntime(algorithmId: string): Promise<EcdhKeyPair> {
  if (isTauriRuntime()) {
    return invokeEcdh<EcdhKeyPair>('ecdh_generate_keypair', { algorithmId });
  }

  return generateEcdhKeyPair(algorithmId);
}

export async function computeSharedSecretRuntime(
  algorithmId: string,
  privateKey: string,
  publicKey: string,
): Promise<string> {
  const normalizedPrivateKey = normalizeEcdhKey(algorithmId, 'private', privateKey);
  const normalizedPublicKey = normalizeEcdhKey(algorithmId, 'public', publicKey);

  if (isTauriRuntime()) {
    return invokeEcdh<string>('ecdh_compute_shared_secret', {
      algorithmId,
      privateKey: normalizedPrivateKey,
      publicKey: normalizedPublicKey,
    });
  }

  return computeSharedSecret(algorithmId, normalizedPrivateKey, normalizedPublicKey);
}
