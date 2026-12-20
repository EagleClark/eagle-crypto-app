export interface PixelData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface LsbDecryptResult {
  resImageData: PixelData | null;
  widthPixels: number;
  heightPixels: number;
  format: 'v2' | 'legacy' | null;
}

const MAGIC = 0xec53;
const MAGIC_BITS = 16;
const WIDTH_BITS = 16;
const HEIGHT_BITS = 16;
const HEADER_BITS = MAGIC_BITS + WIDTH_BITS + HEIGHT_BITS;
const HEADER_BYTES = HEADER_BITS / 8;
const LEGACY_HEADER_BITS = 32;

/**
 * 新格式只在 R/G/B 三个通道的最低有效位中写入数据，保持 Alpha 通道不变：
 * 旧实现修改了 Alpha 的最低位，浏览器重新缩放预乘 Alpha 时可能破坏隐写数据。
 */
function* bitsFromBytes(bytes: Uint8Array | Uint8ClampedArray): Generator<number> {
  for (const byte of bytes) {
    for (let shift = 7; shift >= 0; shift--) {
      yield (byte >> shift) & 1;
    }
  }
}

function* rgbLsbBits(pixels: PixelData): Generator<number> {
  for (let pixel = 0; pixel < pixels.width * pixels.height; pixel++) {
    const base = pixel * 4;
    yield pixels.data[base] & 1;
    yield pixels.data[base + 1] & 1;
    yield pixels.data[base + 2] & 1;
  }
}

function* rgbaLsbBits(pixels: PixelData): Generator<number> {
  for (let index = 0; index < pixels.data.length; index++) {
    yield pixels.data[index] & 1;
  }
}

function readBytes(reader: Generator<number>, byteCount: number): Uint8Array | null {
  const result = new Uint8Array(byteCount);

  for (let byteIndex = 0; byteIndex < byteCount; byteIndex++) {
    let value = 0;

    for (let bitIndex = 0; bitIndex < 8; bitIndex++) {
      const next = reader.next();
      if (next.done) {
        return null;
      }
      value = (value << 1) | next.value;
    }

    result[byteIndex] = value;
  }

  return result;
}

function validatePixelData(pixels: PixelData): boolean {
  return (
    Number.isInteger(pixels.width)
    && Number.isInteger(pixels.height)
    && pixels.width > 0
    && pixels.height > 0
    && pixels.data.length === pixels.width * pixels.height * 4
  );
}

export function encryptWithLSB(originImageData: PixelData, secretImageData: PixelData): PixelData | null {
  if (!validatePixelData(originImageData) || !validatePixelData(secretImageData)) {
    return null;
  }

  if (secretImageData.width > 0xffff || secretImageData.height > 0xffff) {
    return null;
  }

  const capacityBits = originImageData.width * originImageData.height * 3;
  const requiredBits = HEADER_BITS + secretImageData.data.length * 8;

  if (requiredBits > capacityBits) {
    return null;
  }

  const resultData = new Uint8ClampedArray(originImageData.data);

  // 1. 只清空 RGB 通道的最低位，Alpha 保持不变。
  for (let pixel = 0; pixel < originImageData.width * originImageData.height; pixel++) {
    const base = pixel * 4;
    resultData[base] &= 0xfe;
    resultData[base + 1] &= 0xfe;
    resultData[base + 2] &= 0xfe;
  }

  // 2. 头部：2 字节魔数 + 2 字节宽 + 2 字节高，随后是保密图片全部 RGBA 字节。
  const header = new Uint8Array([
    (MAGIC >> 8) & 0xff,
    MAGIC & 0xff,
    (secretImageData.width >> 8) & 0xff,
    secretImageData.width & 0xff,
    (secretImageData.height >> 8) & 0xff,
    secretImageData.height & 0xff,
  ]);

  const bits = (function* () {
    yield* bitsFromBytes(header);
    yield* bitsFromBytes(secretImageData.data);
  })();

  // 3. 将位流依次写入 RGB 通道最低位。
  outer: for (let pixel = 0; pixel < originImageData.width * originImageData.height; pixel++) {
    const base = pixel * 4;

    for (let channel = 0; channel < 3; channel++) {
      const next = bits.next();
      if (next.done) {
        break outer;
      }

      const index = base + channel;
      resultData[index] = (resultData[index] & 0xfe) | next.value;
    }
  }

  return {
    width: originImageData.width,
    height: originImageData.height,
    data: resultData,
  };
}

function tryDecryptV2(origin: PixelData): PixelData | null {
  const capacityBits = origin.width * origin.height * 3;

  if (capacityBits < HEADER_BITS) {
    return null;
  }

  const reader = rgbLsbBits(origin);
  const header = readBytes(reader, HEADER_BYTES);

  if (!header) {
    return null;
  }

  const magic = (header[0] << 8) | header[1];
  const width = (header[2] << 8) | header[3];
  const height = (header[4] << 8) | header[5];

  if (magic !== MAGIC || width === 0 || height === 0) {
    return null;
  }

  const payloadBytes = width * height * 4;

  if (HEADER_BITS + payloadBytes * 8 > capacityBits) {
    return null;
  }

  const secretBytes = readBytes(reader, payloadBytes);

  if (!secretBytes) {
    return null;
  }

  return {
    width,
    height,
    data: new Uint8ClampedArray(secretBytes),
  };
}

/** 兼容 v0.3.x：头部 16 位宽 + 16 位高，数据写入全部 RGBA 通道最低位。 */
function tryDecryptLegacy(origin: PixelData): PixelData | null {
  const capacityBits = origin.data.length;

  if (capacityBits < LEGACY_HEADER_BITS) {
    return null;
  }

  const reader = rgbaLsbBits(origin);
  const header = readBytes(reader, LEGACY_HEADER_BITS / 8);

  if (!header) {
    return null;
  }

  const width = (header[0] << 8) | header[1];
  const height = (header[2] << 8) | header[3];

  if (width === 0 || height === 0) {
    return null;
  }

  const payloadBytes = width * height * 4;

  if (LEGACY_HEADER_BITS + payloadBytes * 8 > capacityBits) {
    return null;
  }

  const secretBytes = readBytes(reader, payloadBytes);

  if (!secretBytes) {
    return null;
  }

  return {
    width,
    height,
    data: new Uint8ClampedArray(secretBytes),
  };
}

export function decryptWithLSB(originImageData: PixelData): LsbDecryptResult {
  if (!validatePixelData(originImageData)) {
    return { resImageData: null, widthPixels: 0, heightPixels: 0, format: null };
  }

  const v2 = tryDecryptV2(originImageData);

  if (v2) {
    return {
      resImageData: v2,
      widthPixels: v2.width,
      heightPixels: v2.height,
      format: 'v2',
    };
  }

  const legacy = tryDecryptLegacy(originImageData);

  if (legacy) {
    return {
      resImageData: legacy,
      widthPixels: legacy.width,
      heightPixels: legacy.height,
      format: 'legacy',
    };
  }

  return { resImageData: null, widthPixels: 0, heightPixels: 0, format: null };
}
