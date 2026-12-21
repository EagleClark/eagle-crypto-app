import { ASYMMETRIC_ALGORITHMS, isAsymmetricEncryptionAlgorithm } from './asymmetric';
import { listAlgorithmMeta } from './registry';
import type { AlgorithmMeta } from './types';

export type EncryptionKeyType = 'password' | 'keypair' | 'none';

export interface EncryptionAlgorithmMeta extends AlgorithmMeta {
  keyType: EncryptionKeyType;
}

function toSymmetricMeta(algorithm: AlgorithmMeta): EncryptionAlgorithmMeta {
  return {
    ...algorithm,
    keyType: algorithm.keyRequired ? 'password' : 'none',
  };
}

function toAsymmetricMeta(algorithm: AlgorithmMeta): EncryptionAlgorithmMeta {
  return {
    ...algorithm,
    keyType: 'keypair',
  };
}

const SYMMETRIC_ENCRYPTION_ALGORITHMS = listAlgorithmMeta()
  .filter((algorithm) => algorithm.category !== 'encoding')
  .map(toSymmetricMeta);

const ASYMMETRIC_ENCRYPTION_ALGORITHMS = ASYMMETRIC_ALGORITHMS.map(toAsymmetricMeta);

export function listEncryptionAlgorithms(filter?: {
  textMode?: boolean;
  fileMode?: boolean;
}): EncryptionAlgorithmMeta[] {
  const matches = (algorithm: EncryptionAlgorithmMeta) => {
    if (filter?.textMode !== undefined && algorithm.textMode !== filter.textMode) {
      return false;
    }

    if (filter?.fileMode !== undefined && algorithm.fileMode !== filter.fileMode) {
      return false;
    }

    return true;
  };

  const symmetric = SYMMETRIC_ENCRYPTION_ALGORITHMS.filter(matches);
  const asymmetric = ASYMMETRIC_ENCRYPTION_ALGORITHMS.filter(matches);

  return [
    ...symmetric.filter((algorithm) => algorithm.secure),
    ...asymmetric.filter((algorithm) => algorithm.secure),
    ...symmetric.filter((algorithm) => !algorithm.secure),
    ...asymmetric.filter((algorithm) => !algorithm.secure),
  ];
}

export function getEncryptionAlgorithmMeta(algorithmId: string): EncryptionAlgorithmMeta {
  const algorithm = [...SYMMETRIC_ENCRYPTION_ALGORITHMS, ...ASYMMETRIC_ENCRYPTION_ALGORITHMS]
    .find((item) => item.id === algorithmId);

  if (!algorithm) {
    throw new Error(`未知的加密算法：${algorithmId}`);
  }

  return algorithm;
}

export { isAsymmetricEncryptionAlgorithm };

export function getAsymmetricKeyPlaceholders(algorithmId: string): {
  publicKey: string;
  privateKey: string;
} {
  if (algorithmId === 'rsa-oaep-sha256') {
    return {
      publicKey: '粘贴 RSA 公钥（PUBLIC KEY PEM / Base64 DER）或 X.509 证书（CERTIFICATE PEM）',
      privateKey: '粘贴 RSA 私钥（PRIVATE KEY PEM / Base64 DER）',
    };
  }

  if (algorithmId === 'sm2') {
    return {
      publicKey: '粘贴 SM2 公钥（04 开头的 130 位十六进制）或 SM2 X.509 证书（PEM）',
      privateKey: '粘贴 SM2 私钥（64 位十六进制或 PKCS#8 PEM）',
    };
  }

  if (algorithmId.startsWith('ecdh-')) {
    return {
      publicKey: '粘贴接收方 ECDH 公钥（Base64 / PEM）或 X.509 证书（PEM）',
      privateKey: '粘贴接收方 ECDH 私钥（Base64 / PKCS#8 / SEC1 PEM）',
    };
  }

  return { publicKey: '请输入公钥或证书', privateKey: '请输入私钥' };
}
