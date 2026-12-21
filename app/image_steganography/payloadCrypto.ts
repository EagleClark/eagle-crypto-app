import { decryptBytesRuntime, encryptBytesRuntime } from '../lib/crypto/runtime';
import { IMAGE_PAYLOAD_ENCRYPTION_ALGORITHM } from './payload';

export async function encryptImagePayload(container: Uint8Array, password: string): Promise<Uint8Array> {
  if (password.length === 0) {
    throw new Error('请输入加密口令');
  }

  return encryptBytesRuntime(IMAGE_PAYLOAD_ENCRYPTION_ALGORITHM, container, password);
}

export async function decryptImagePayload(cipher: Uint8Array, password: string): Promise<Uint8Array> {
  if (password.length === 0) {
    throw new Error('请输入加密口令');
  }

  return decryptBytesRuntime(IMAGE_PAYLOAD_ENCRYPTION_ALGORITHM, cipher, password);
}
