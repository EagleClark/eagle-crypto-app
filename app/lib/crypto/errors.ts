/**
 * 加解密流程中可直接展示给用户的错误。
 * 其它底层异常（例如第三方密码库抛出的 tag 校验失败）会在引擎边界被转换为 CryptoError。
 */
export class CryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CryptoError';
  }
}
