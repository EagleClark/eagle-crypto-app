import { describe, expect, it } from 'vitest';
import {
  decryptWithLSB,
  embedPayloadWithLSB,
  encryptWithLSB,
  getLsbPayloadCapacityBytes,
  type PixelData,
} from '@/app/image_steganography/lsbUtils';

type PixelFn = (x: number, y: number, channel: number) => number;

function makePixels(width: number, height: number, pixelFn: PixelFn): PixelData {
  const data = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const base = (y * width + x) * 4;
      for (let channel = 0; channel < 4; channel++) {
        data[base + channel] = pixelFn(x, y, channel);
      }
    }
  }

  return { width, height, data };
}

const carrier = makePixels(64, 64, (x, y, channel) =>
  channel === 3 ? 255 : (x * 3 + y * 5 + channel * 17) % 256,
);
const secret = makePixels(8, 8, (x, y, channel) =>
  channel === 3 ? 255 : (x * 31 + y * 13 + channel * 71) % 256,
);

/** 复刻 v0.3 旧版 RGBA 通道隐写格式，用于验证向后兼容。 */
function encodeLegacy(origin: PixelData, hidden: PixelData): PixelData {
  const bits: number[] = [];
  const pushBits = (value: number, count: number) => {
    for (let shift = count - 1; shift >= 0; shift--) {
      bits.push((value >> shift) & 1);
    }
  };

  pushBits(hidden.width, 16);
  pushBits(hidden.height, 16);
  for (const byte of hidden.data) {
    pushBits(byte, 8);
  }

  const data = new Uint8ClampedArray(origin.data);
  for (let index = 0; index < data.length; index++) {
    data[index] &= 0xfe;
  }
  bits.forEach((bit, index) => {
    data[index] = (data[index] & 0xfe) | bit;
  });

  return { width: origin.width, height: origin.height, data };
}

describe('LSB 图片隐写（v2 格式）', () => {
  it('可以隐藏并解析图片，Alpha 通道保持不变', () => {
    const stego = encryptWithLSB(carrier, secret);

    expect(stego).not.toBeNull();
    expect(stego!.width).toBe(carrier.width);
    expect(stego!.height).toBe(carrier.height);

    for (let index = 0; index < carrier.data.length; index++) {
      if (index % 4 === 3) {
        expect(stego!.data[index]).toBe(carrier.data[index]);
      } else {
        expect(stego!.data[index] & 0xfe).toBe(carrier.data[index] & 0xfe);
      }
    }

    const result = decryptWithLSB(stego!);
    expect(result.format).toBe('v2');
    expect(result.widthPixels).toBe(secret.width);
    expect(result.heightPixels).toBe(secret.height);
    expect(result.resImageData).toEqual({
      width: secret.width,
      height: secret.height,
      data: secret.data,
    });
  });

  it('带透明度的隐藏图片也能还原', () => {
    const transparentSecret = makePixels(4, 4, (x, y, channel) =>
      channel === 3 ? (x + y) * 16 : (x * 40 + y * 20 + channel) % 256,
    );
    const stego = encryptWithLSB(carrier, transparentSecret);
    expect(stego).not.toBeNull();
    expect(decryptWithLSB(stego!).resImageData?.data).toEqual(transparentSecret.data);
  });

  it('容量不足时返回 null', () => {
    expect(encryptWithLSB(makePixels(16, 16, () => 128), makePixels(8, 8, () => 128))).toBeNull();
  });

  it('容量边界按 RGB 每像素 3 比特 + 48 比特头部计算', () => {
    const tinySecret = makePixels(1, 1, () => 200);
    expect(encryptWithLSB(makePixels(6, 6, () => 128), tinySecret)).not.toBeNull();
    expect(encryptWithLSB(makePixels(5, 5, () => 128), tinySecret)).toBeNull();
  });

  it('拒绝尺寸非法或数据长度不匹配的输入', () => {
    expect(encryptWithLSB({ width: 0, height: 4, data: new Uint8ClampedArray(0) }, secret)).toBeNull();
    expect(encryptWithLSB({ width: 4, height: 4, data: new Uint8ClampedArray(3) }, secret)).toBeNull();
    expect(encryptWithLSB(carrier, { width: 2, height: 2, data: new Uint8ClampedArray(3) })).toBeNull();
  });

  it('没有隐写内容的图片解析失败', () => {
    const empty: PixelData = {
      width: 8,
      height: 8,
      data: new Uint8ClampedArray(8 * 8 * 4),
    };
    expect(decryptWithLSB(empty)).toEqual({
      resImageData: null,
      widthPixels: 0,
      heightPixels: 0,
      format: null,
    });
  });
});

describe('旧版 LSB 图片兼容', () => {
  it('可以解析 v0.3 使用全部 RGBA 通道写入的图片', () => {
    const legacy = encodeLegacy(carrier, secret);
    const result = decryptWithLSB(legacy);

    expect(result.format).toBe('legacy');
    expect(result.resImageData?.width).toBe(secret.width);
    expect(result.resImageData?.height).toBe(secret.height);
    expect(result.resImageData?.data).toEqual(secret.data);
  });
});

describe('LSB v3 任意载荷', () => {
  it('可以写入并解析任意字节，保持 Alpha 与容量计算一致', () => {
    const payload = new TextEncoder().encode('任意文件载荷 v3 payload');
    const stego = embedPayloadWithLSB(carrier, payload, false);

    expect(stego).not.toBeNull();
    for (let index = 3; index < carrier.data.length; index += 4) {
      expect(stego!.data[index]).toBe(carrier.data[index]);
    }

    const result = decryptWithLSB(stego!);
    expect(result.format).toBe('v3');
    expect(result.resImageData).toBeNull();
    expect(result.payload?.encrypted).toBe(false);
    expect(Array.from(result.payload?.data ?? [])).toEqual(Array.from(payload));
    expect(getLsbPayloadCapacityBytes(carrier.width * carrier.height)).toBe(
      Math.floor((carrier.width * carrier.height * 3 - 56) / 8),
    );
  });

  it('加密标记会随载荷一起保存', () => {
    const payload = new TextEncoder().encode('encrypted flag check');
    const stego = embedPayloadWithLSB(carrier, payload, true);
    const result = decryptWithLSB(stego!);

    expect(result.format).toBe('v3');
    expect(result.payload?.encrypted).toBe(true);
    expect(Array.from(result.payload?.data ?? [])).toEqual(Array.from(payload));
  });

  it('v3 容量不足时返回 null', () => {
    const capacity = getLsbPayloadCapacityBytes(carrier.width * carrier.height);
    expect(embedPayloadWithLSB(carrier, new Uint8Array(capacity), false)).not.toBeNull();
    expect(embedPayloadWithLSB(carrier, new Uint8Array(capacity + 1), false)).toBeNull();
  });
});
