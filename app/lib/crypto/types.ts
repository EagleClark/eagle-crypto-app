export type CipherCategory = 'aead' | 'symmetric' | 'asymmetric' | 'classical' | 'encoding' | 'legacy';

/** 所有算法的展示与安全分级元数据。 */
export interface AlgorithmMeta {
  id: string;
  name: string;
  category: CipherCategory;
  /** 是否为推荐的、可用于保护真实数据的算法。 */
  secure: boolean;
  /** 为什么安全 / 为什么不安全，直接展示给用户。 */
  securityNote: string;
  description: string;
  keyRequired: boolean;
  keyPlaceholder?: string;
  textMode: boolean;
  fileMode: boolean;
  /** 旧版兼容格式：文件内容不加新的封装头，直接使用原始格式。 */
  rawFormat?: boolean;
}

/**
 * 算法实现。
 * - encryptBytes / decryptBytes：处理原始载荷（由引擎负责加上算法标识封装）。
 * - encryptText / decryptText：可选；用于 Base64、Hex、古典密码这类“直接输出文本”的算法。
 */
export interface CipherAlgorithm extends AlgorithmMeta {
  encryptBytes(plain: Uint8Array, key: string): Uint8Array;
  decryptBytes(cipher: Uint8Array, key: string): Uint8Array;
  encryptText?(plain: string, key: string): string;
  decryptText?(cipher: string, key: string): string;
}
