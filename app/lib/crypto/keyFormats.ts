import {
  base64Decode,
  base64Encode,
  concatBytes,
  hexEncode,
} from './bytes';
import { CryptoError } from './errors';

/**
 * 解析并规范化非对称密钥 / 证书输入。
 * 支持 PEM、Base64 DER、X.509 证书以及常见 PKCS#8 / SEC1 / PKCS#1 格式，
 * 统一转换为运行时内部使用的规范格式：
 * - RSA 公钥：Base64(SPKI DER)；RSA 私钥：Base64(PKCS#8 DER)
 * - EC 公钥/私钥：Base64(原始点 / 标量)
 * - SM2 公钥/私钥：十六进制
 * - Ed25519 公钥/私钥：Base64(32 字节)
 */

interface DerNode {
  tag: number;
  content: Uint8Array;
  raw: Uint8Array;
}

interface SpkiInfo {
  spkiDer: Uint8Array;
  algorithmOid: string;
  curveOid?: string;
  keyBytes: Uint8Array;
}

const OID = {
  rsaEncryption: '1.2.840.113549.1.1.1',
  ecPublicKey: '1.2.840.10045.2.1',
  p256: '1.2.840.10045.3.1.7',
  p384: '1.3.132.0.34',
  secp256k1: '1.3.132.0.10',
  sm2: '1.2.156.10197.1.301',
  ed25519: '1.3.101.112',
} as const;

export type EcCurveName = 'p256' | 'p384' | 'secp256k1';

const EC_CURVES: Record<EcCurveName, { oid: string; scalarLength: number; pointLength: number }> = {
  p256: { oid: OID.p256, scalarLength: 32, pointLength: 65 },
  p384: { oid: OID.p384, scalarLength: 48, pointLength: 97 },
  secp256k1: { oid: OID.secp256k1, scalarLength: 32, pointLength: 65 },
};

const RSA_ALGORITHM_IDENTIFIER = Uint8Array.from([
  0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
]);

function invalidKey(message: string): CryptoError {
  return new CryptoError(message);
}

function derLength(length: number): Uint8Array {
  if (length < 0x80) {
    return new Uint8Array([length]);
  }

  const bytes: number[] = [];
  let value = length;

  while (value > 0) {
    bytes.unshift(value & 0xff);
    value >>= 8;
  }

  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function derElement(tag: number, content: Uint8Array): Uint8Array {
  return concatBytes(new Uint8Array([tag]), derLength(content.length), content);
}

function derSequence(...elements: Uint8Array[]): Uint8Array {
  return derElement(0x30, concatBytes(...elements));
}

function readDerNode(bytes: Uint8Array, offset: number): { node: DerNode; next: number } {
  if (offset + 2 > bytes.length) {
    throw invalidKey('密钥 DER 数据不完整');
  }

  const tag = bytes[offset];
  let length = bytes[offset + 1];
  let headerLength = 2;

  if (length & 0x80) {
    const count = length & 0x7f;

    if (count === 0 || count > 4 || offset + 2 + count > bytes.length) {
      throw invalidKey('密钥 DER 长度字段无效');
    }

    length = 0;
    for (let index = 0; index < count; index++) {
      length = (length << 8) | bytes[offset + 2 + index];
    }
    headerLength = 2 + count;
  }

  const contentStart = offset + headerLength;
  const end = contentStart + length;

  if (end > bytes.length) {
    throw invalidKey('密钥 DER 数据被截断');
  }

  return {
    node: {
      tag,
      content: bytes.slice(contentStart, end),
      raw: bytes.slice(offset, end),
    },
    next: end,
  };
}

function parseDer(bytes: Uint8Array): DerNode {
  return readDerNode(bytes, 0).node;
}

function derChildren(node: DerNode): DerNode[] {
  const children: DerNode[] = [];
  let offset = 0;

  while (offset < node.content.length) {
    const { node: child, next } = readDerNode(node.content, offset);
    children.push(child);
    offset = next;
  }

  return children;
}

function decodeOid(content: Uint8Array): string {
  if (content.length === 0) {
    throw invalidKey('密钥中的 OID 为空');
  }

  const first = content[0];
  const arcs = [Math.floor(first / 40), first % 40];
  let value = 0;

  for (let index = 1; index < content.length; index++) {
    value = (value << 7) | (content[index] & 0x7f);

    if ((content[index] & 0x80) === 0) {
      arcs.push(value);
      value = 0;
    }
  }

  return arcs.join('.');
}

interface PemBlock {
  label: string;
  der: Uint8Array;
}

function extractPemBlock(input: string): PemBlock | null {
  const match = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/.exec(input);

  if (!match) {
    return null;
  }

  try {
    return {
      label: match[1].trim(),
      der: base64Decode(match[2].replace(/\s+/g, '')),
    };
  } catch {
    throw invalidKey('无效的 PEM 密钥格式');
  }
}

function cleanBase64(input: string): Uint8Array {
  return base64Decode(input.replace(/\s+/g, ''));
}

function isCertificateLabel(label: string): boolean {
  return label.toUpperCase().includes('CERTIFICATE');
}

/** 从 X.509 证书 DER 中提取 SubjectPublicKeyInfo 原始 DER；不是证书时返回 null。 */
function tryExtractCertificateSpki(der: Uint8Array): Uint8Array | null {
  try {
    const root = parseDer(der);
    if (root.tag !== 0x30) {
      return null;
    }

    const rootChildren = derChildren(root);
    if (rootChildren.length !== 3 || rootChildren[0].tag !== 0x30) {
      return null;
    }

    const tbsChildren = derChildren(rootChildren[0]);
    let index = 0;
    if (tbsChildren[0]?.tag === 0xa0) {
      index = 1;
    }

    const spki = tbsChildren[index + 5];
    if (!spki || spki.tag !== 0x30) {
      return null;
    }

    return spki.raw;
  } catch {
    return null;
  }
}

function parseSpki(der: Uint8Array): SpkiInfo {
  const root = parseDer(der);

  if (root.tag !== 0x30) {
    throw invalidKey('不是有效的 SubjectPublicKeyInfo（公钥/证书格式）');
  }

  const children = derChildren(root);

  if (children.length !== 2 || children[0].tag !== 0x30 || children[1].tag !== 0x03) {
    throw invalidKey('不是有效的 SubjectPublicKeyInfo（公钥/证书格式）');
  }

  const algChildren = derChildren(children[0]);

  if (algChildren.length === 0 || algChildren[0].tag !== 0x06) {
    throw invalidKey('公钥算法标识无效');
  }

  const bitString = children[1].content;

  if (bitString.length === 0 || bitString[0] !== 0) {
    throw invalidKey('公钥 BIT STRING 无效');
  }

  return {
    spkiDer: root.raw,
    algorithmOid: decodeOid(algChildren[0].content),
    curveOid: algChildren[1]?.tag === 0x06 ? decodeOid(algChildren[1].content) : undefined,
    keyBytes: bitString.slice(1),
  };
}

function spkiFromPublicInput(input: string): SpkiInfo | null {
  const pem = extractPemBlock(input);

  if (pem) {
    if (isCertificateLabel(pem.label)) {
      const spki = tryExtractCertificateSpki(pem.der);
      if (!spki) {
        throw invalidKey('证书格式无效，无法提取公钥');
      }
      return parseSpki(spki);
    }

    if (pem.label === 'PUBLIC KEY') {
      return parseSpki(pem.der);
    }

    if (pem.label === 'RSA PUBLIC KEY') {
      return parseSpki(wrapRsaPkcs1Public(pem.der));
    }

    return null;
  }

  const der = cleanBase64(input);
  const certSpki = tryExtractCertificateSpki(der);

  if (certSpki) {
    return parseSpki(certSpki);
  }

  try {
    const children = derChildren(parseDer(der));
    if (children.length === 2 && children[0].tag === 0x02) {
      return parseSpki(wrapRsaPkcs1Public(der));
    }
  } catch {
    // 继续按 SPKI 尝试
  }

  return parseSpki(der);
}

function wrapRsaPkcs1Public(pkcs1: Uint8Array): Uint8Array {
  return derSequence(
    RSA_ALGORITHM_IDENTIFIER,
    derElement(0x03, concatBytes(new Uint8Array([0]), pkcs1)),
  );
}

function wrapRsaPkcs1Private(pkcs1: Uint8Array): Uint8Array {
  return derSequence(
    derElement(0x02, new Uint8Array([0])),
    RSA_ALGORITHM_IDENTIFIER,
    derElement(0x04, pkcs1),
  );
}

function requireRsaSpki(spki: SpkiInfo): string {
  if (spki.algorithmOid !== OID.rsaEncryption) {
    throw invalidKey('不是有效的 RSA 公钥或 RSA 证书');
  }

  return base64Encode(spki.spkiDer);
}

export function normalizeRsaPublicKey(input: string): string {
  const spki = spkiFromPublicInput(input.trim());
  if (!spki) {
    throw invalidKey('请输入 RSA 公钥或 RSA X.509 证书（PEM / Base64 DER）');
  }
  return requireRsaSpki(spki);
}

export function normalizeRsaPrivateKey(input: string): string {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    throw invalidKey('请输入 RSA 私钥');
  }

  const pem = extractPemBlock(trimmed);

  if (pem) {
    if (pem.label === 'RSA PRIVATE KEY') {
      return base64Encode(wrapRsaPkcs1Private(pem.der));
    }

    if (pem.label === 'PRIVATE KEY') {
      return base64Encode(pem.der);
    }

    throw invalidKey('RSA 私钥应为 PKCS#8（PRIVATE KEY）或 PKCS#1（RSA PRIVATE KEY）PEM');
  }

  const der = cleanBase64(trimmed);

  try {
    const children = derChildren(parseDer(der));

    if (children[0]?.tag === 0x02 && children.length >= 9) {
      return base64Encode(wrapRsaPkcs1Private(der));
    }

    if (children[0]?.tag === 0x02 && children[1]?.tag === 0x30 && children[2]?.tag === 0x04) {
      return base64Encode(der);
    }
  } catch {
    // 继续返回明确错误
  }

  throw invalidKey('不是有效的 RSA 私钥');
}

function extractPkcs8EcPrivate(der: Uint8Array, expectedCurveOid: string): Uint8Array {
  const root = parseDer(der);
  const children = derChildren(root);

  if (children.length < 3 || children[0].tag !== 0x02 || children[1].tag !== 0x30 || children[2].tag !== 0x04) {
    throw invalidKey('不是有效的 PKCS#8 私钥');
  }

  const algChildren = derChildren(children[1]);
  const algorithmOid = algChildren[0]?.tag === 0x06 ? decodeOid(algChildren[0].content) : '';
  const curveOid = algChildren[1]?.tag === 0x06 ? decodeOid(algChildren[1].content) : undefined;
  const curveMatches = algorithmOid === OID.ecPublicKey
    ? curveOid === expectedCurveOid
    : algorithmOid === expectedCurveOid;

  if (!curveMatches) {
    throw invalidKey('私钥曲线与所选算法不匹配');
  }

  return extractSec1EcPrivate(children[2].content);
}

function extractSec1EcPrivate(der: Uint8Array): Uint8Array {
  const root = parseDer(der);
  const children = derChildren(root);
  const privateKey = children[1];

  if (root.tag !== 0x30 || children[0]?.tag !== 0x02 || privateKey?.tag !== 0x04) {
    throw invalidKey('不是有效的 EC 私钥');
  }

  return privateKey.content;
}

function normalizeEcPrivateKey(input: string, curve: EcCurveName): string {
  const config = EC_CURVES[curve];
  const trimmed = input.trim();

  if (trimmed.length === 0) {
    throw invalidKey('请输入私钥');
  }

  const pem = extractPemBlock(trimmed);

  if (pem) {
    if (pem.label === 'PRIVATE KEY') {
      return base64Encode(extractPkcs8EcPrivate(pem.der, config.oid));
    }

    if (pem.label === 'EC PRIVATE KEY') {
      return base64Encode(extractSec1EcPrivate(pem.der));
    }

    throw invalidKey('EC 私钥应为 PKCS#8（PRIVATE KEY）或 SEC1（EC PRIVATE KEY）PEM');
  }

  const decoded = cleanBase64(trimmed);

  if (decoded.length === config.scalarLength) {
    return base64Encode(decoded);
  }

  if (decoded[0] === 0x30) {
    try {
      return base64Encode(extractPkcs8EcPrivate(decoded, config.oid));
    } catch {
      return base64Encode(extractSec1EcPrivate(decoded));
    }
  }

  throw invalidKey(`私钥应为 ${config.scalarLength} 字节的 Base64 编码或 PEM`);
}

function normalizeEcPublicKey(input: string, curve: EcCurveName): string {
  const config = EC_CURVES[curve];
  const trimmed = input.trim();

  if (trimmed.length === 0) {
    throw invalidKey('请输入公钥或证书');
  }

  const pem = extractPemBlock(trimmed);

  if (!pem) {
    let decoded: Uint8Array | null = null;

    try {
      decoded = cleanBase64(trimmed);
    } catch {
      decoded = null;
    }

    if (decoded && decoded.length === config.pointLength && decoded[0] === 0x04) {
      return base64Encode(decoded);
    }
  }

  const spki = spkiFromPublicInput(trimmed);

  if (!spki) {
    throw invalidKey('请输入公钥（Base64/PEM）或 X.509 证书');
  }

  const valid = spki.algorithmOid === OID.ecPublicKey
    ? spki.curveOid === config.oid
    : spki.algorithmOid === config.oid;

  if (!valid) {
    throw invalidKey('公钥或证书的曲线与所选算法不匹配');
  }

  if (spki.keyBytes.length !== config.pointLength || spki.keyBytes[0] !== 0x04) {
    throw invalidKey('无效的 EC 公钥点');
  }

  return base64Encode(spki.keyBytes);
}

function normalizeEd25519PublicKey(input: string): string {
  const trimmed = input.trim();
  const pem = extractPemBlock(trimmed);

  if (!pem) {
    try {
      const decoded = cleanBase64(trimmed);
      if (decoded.length === 32) {
        return base64Encode(decoded);
      }
    } catch {
      // 继续按 SPKI 解析
    }
  }

  const spki = spkiFromPublicInput(trimmed);

  if (!spki || spki.algorithmOid !== OID.ed25519 || spki.keyBytes.length !== 32) {
    throw invalidKey('不是有效的 Ed25519 公钥或证书');
  }

  return base64Encode(spki.keyBytes);
}

function normalizeEd25519PrivateKey(input: string): string {
  const trimmed = input.trim();
  const pem = extractPemBlock(trimmed);

  if (pem) {
    if (pem.label !== 'PRIVATE KEY') {
      throw invalidKey('Ed25519 私钥应为 PKCS#8（PRIVATE KEY）PEM');
    }

    const root = parseDer(pem.der);
    const children = derChildren(root);
    const algChildren = children[1] ? derChildren(children[1]) : [];
    const algorithmOid = algChildren[0]?.tag === 0x06 ? decodeOid(algChildren[0].content) : '';

    if (algorithmOid !== OID.ed25519 || children[2]?.tag !== 0x04) {
      throw invalidKey('不是有效的 Ed25519 私钥');
    }

    const inner = parseDer(children[2].content);
    if (inner.tag !== 0x04 || inner.content.length !== 32) {
      throw invalidKey('不是有效的 Ed25519 私钥');
    }

    return base64Encode(inner.content);
  }

  const decoded = cleanBase64(trimmed);

  if (decoded.length === 32) {
    return base64Encode(decoded);
  }

  if (decoded[0] === 0x30) {
    const root = parseDer(decoded);
    const children = derChildren(root);
    const algChildren = children[1] ? derChildren(children[1]) : [];
    const algorithmOid = algChildren[0]?.tag === 0x06 ? decodeOid(algChildren[0].content) : '';

    if (algorithmOid === OID.ed25519 && children[2]?.tag === 0x04) {
      const inner = parseDer(children[2].content);
      if (inner.tag === 0x04 && inner.content.length === 32) {
        return base64Encode(inner.content);
      }
    }
  }

  throw invalidKey('Ed25519 私钥应为 32 字节 Base64 或 PKCS#8 PEM');
}

function normalizeSm2PublicKey(input: string): string {
  const trimmed = input.trim();
  const hex = trimmed.replace(/[\s:]/g, '');

  if (/^(04)?[0-9a-fA-F]{128}$/.test(hex)) {
    const normalized = hex.startsWith('04') ? hex : `04${hex}`;
    return normalized.toLowerCase();
  }

  const spki = spkiFromPublicInput(trimmed);

  if (!spki) {
    throw invalidKey('请输入 SM2 公钥（十六进制）或 X.509 证书');
  }

  const valid = spki.algorithmOid === OID.ecPublicKey
    ? spki.curveOid === OID.sm2
    : spki.algorithmOid === OID.sm2;

  if (!valid || spki.keyBytes.length !== 65 || spki.keyBytes[0] !== 0x04) {
    throw invalidKey('不是有效的 SM2 公钥或 SM2 证书');
  }

  return hexEncode(spki.keyBytes);
}

function normalizeSm2PrivateKey(input: string): string {
  const trimmed = input.trim();
  const hex = trimmed.replace(/[\s:]/g, '');

  if (/^[0-9a-fA-F]{64}$/.test(hex)) {
    return hex.toLowerCase();
  }

  const pem = extractPemBlock(trimmed);

  if (pem) {
    if (pem.label === 'PRIVATE KEY') {
      return hexEncode(extractPkcs8EcPrivate(pem.der, OID.sm2));
    }

    if (pem.label === 'EC PRIVATE KEY') {
      return hexEncode(extractSec1EcPrivate(pem.der));
    }

    throw invalidKey('SM2 私钥应为十六进制、PKCS#8 或 SEC1 PEM');
  }

  throw invalidKey('SM2 私钥应为 64 位十六进制或 PKCS#8 PEM');
}

export function normalizeEncryptionKey(
  algorithmId: string,
  role: 'public' | 'private',
  input: string,
): string {
  if (algorithmId === 'rsa-oaep-sha256') {
    return role === 'public' ? normalizeRsaPublicKey(input) : normalizeRsaPrivateKey(input);
  }

  if (algorithmId === 'sm2') {
    return role === 'public' ? normalizeSm2PublicKey(input) : normalizeSm2PrivateKey(input);
  }

  if (algorithmId === 'ecdh-p256') {
    return normalizeSignatureKey('ecdsa-p256', role, input);
  }

  if (algorithmId === 'ecdh-p384') {
    return normalizeSignatureKey('ecdsa-p384', role, input);
  }

  if (algorithmId === 'ecdh-secp256k1') {
    return normalizeSignatureKey('ecdsa-secp256k1', role, input);
  }

  return input;
}

export function normalizeSignatureKey(
  algorithmId: string,
  role: 'public' | 'private',
  input: string,
): string {
  switch (algorithmId) {
    case 'ed25519':
      return role === 'public' ? normalizeEd25519PublicKey(input) : normalizeEd25519PrivateKey(input);
    case 'ecdsa-p256':
      return role === 'public' ? normalizeEcPublicKey(input, 'p256') : normalizeEcPrivateKey(input, 'p256');
    case 'ecdsa-p384':
      return role === 'public' ? normalizeEcPublicKey(input, 'p384') : normalizeEcPrivateKey(input, 'p384');
    case 'ecdsa-secp256k1':
      return role === 'public' ? normalizeEcPublicKey(input, 'secp256k1') : normalizeEcPrivateKey(input, 'secp256k1');
    case 'rsa-pss-sha256':
      return role === 'public' ? normalizeRsaPublicKey(input) : normalizeRsaPrivateKey(input);
    case 'sm2':
      return role === 'public' ? normalizeSm2PublicKey(input) : normalizeSm2PrivateKey(input);
    default:
      return input;
  }
}

export function derToPem(label: string, der: Uint8Array): string {
  const encoded = base64Encode(der);
  const lines = encoded.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`;
}

export function isCertificateInput(input: string): boolean {
  const pem = extractPemBlock(input.trim());
  if (pem) {
    return isCertificateLabel(pem.label);
  }
  try {
    return tryExtractCertificateSpki(cleanBase64(input.trim())) !== null;
  } catch {
    return false;
  }
}

/** 解析 PEM 文本中的证书为 DER（供测试或后续使用）。 */
export function parseCertificatePem(input: string): Uint8Array {
  const pem = extractPemBlock(input.trim());
  if (!pem || !isCertificateLabel(pem.label)) {
    throw invalidKey('不是有效的 PEM 证书');
  }
  return pem.der;
}
