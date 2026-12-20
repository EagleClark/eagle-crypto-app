import { CryptoError } from '../errors';
import { concatBytes } from '../bytes';

export { concatBytes };

export function padPkcs7(data: Uint8Array, blockSize: number): Uint8Array {
  const padLength = blockSize - (data.length % blockSize);
  const result = new Uint8Array(data.length + padLength);

  result.set(data);
  result.fill(padLength, data.length);

  return result;
}

export function unpadPkcs7(data: Uint8Array, blockSize: number): Uint8Array {
  if (data.length === 0 || data.length % blockSize !== 0) {
    throw new CryptoError('密文长度无效');
  }

  const padLength = data[data.length - 1];

  if (padLength < 1 || padLength > blockSize) {
    throw new CryptoError('解密失败：密码错误或密文已损坏');
  }

  for (let index = data.length - padLength; index < data.length; index++) {
    if (data[index] !== padLength) {
      throw new CryptoError('解密失败：密码错误或密文已损坏');
    }
  }

  return data.slice(0, data.length - padLength);
}
