import { describe, expect, it } from 'vitest';
import { ZERO_WIDTH_CHAR } from '@/app/lib/constant';
import {
  embedHiddenText,
  encodeHiddenPayload,
  extractHiddenText,
  insertZeroWidthChars,
  stripZeroWidth,
} from '@/app/lib/stego/textStego';

const [ZWSP, ZWNJ, ZWJ] = ZERO_WIDTH_CHAR;

/** 复刻 v0.3 的旧版文本隐写格式，用于验证向后兼容。 */
function embedLegacy(carrier: string, secret: string): string {
  const hidden = Array.from(secret)
    .map((character) => character.codePointAt(0)!.toString(2))
    .map((binary) =>
      Array.from(binary)
        .map((bit) => (bit === '1' ? ZERO_WIDTH_CHAR[1] : ZERO_WIDTH_CHAR[2]))
        .join(''),
    )
    .join(ZERO_WIDTH_CHAR[0]);

  if (carrier.length === 0) {
    return hidden;
  }

  const characters = Array.from(carrier);
  characters.splice(1, 0, hidden);
  return characters.join('');
}

describe('文本隐写（v2 格式）', () => {
  it('可以嵌入并还原任意文本，可见内容保持不变', () => {
    const carrier = '这是一段公开文本 Hello World 😀';
    const secret = '机密内容 top secret 🔐\n第二行';
    const stego = embedHiddenText(carrier, secret);

    expect(stripZeroWidth(stego)).toBe(carrier);
    expect(stego).not.toBe(carrier);
    expect(extractHiddenText(stego)).toEqual({ text: secret, format: 'v2' });
  });

  it('可以隐藏包含零宽字符与标记字符本身的文本', () => {
    const secret = `零宽字符测试 ${ZERO_WIDTH_CHAR.join('')} 结束`;
    const stego = embedHiddenText('', secret);

    expect(stego).toBe(encodeHiddenPayload(secret));
    expect(extractHiddenText(stego)).toEqual({ text: secret, format: 'v2' });
  });

  it('空载体与非空载体都能处理', () => {
    expect(extractHiddenText(embedHiddenText('', 'secret'))).toEqual({
      text: 'secret',
      format: 'v2',
    });
    expect(extractHiddenText(embedHiddenText('carrier', 'secret'))).toEqual({
      text: 'secret',
      format: 'v2',
    });
  });

  it('空 secret 也能往返', () => {
    expect(extractHiddenText(embedHiddenText('carrier', ''))).toEqual({
      text: '',
      format: 'v2',
    });
  });
});

describe('旧版文本隐写兼容', () => {
  it('可以解析 v0.3 生成的隐写文本', () => {
    const carrier = '公开文本 hello';
    const secret = 'legacy secret 旧版';
    const stego = embedLegacy(carrier, secret);

    expect(extractHiddenText(stego)).toEqual({
      text: secret,
      format: 'legacy',
    });
  });
});

describe('异常与辅助函数', () => {
  it('普通文本返回 null', () => {
    expect(extractHiddenText('普通文本')).toEqual({ text: null, format: null });
    expect(extractHiddenText('')).toEqual({ text: null, format: null });
  });

  it('损坏的新版格式不会被误判为成功', () => {
    const [bom, , , lrm] = ZERO_WIDTH_CHAR;
    expect(extractHiddenText(`${bom}${lrm}${bom}`).text).toBeNull();
  });

  it('stripZeroWidth 去除所有零宽字符', () => {
    expect(stripZeroWidth(`a${ZERO_WIDTH_CHAR.join('')}b`)).toBe('ab');
    expect(stripZeroWidth('普通文本')).toBe('普通文本');
  });

  it('敏感词绕过保留可见文本并按码点插入零宽字符', () => {
    const input = '敏感词测试 😀abc';
    const result = insertZeroWidthChars(input, () => 0.1);

    expect(stripZeroWidth(result)).toBe(input);
    expect(result).toContain(ZWNJ);
    expect(result).not.toContain(ZWJ);
    expect(Array.from(result).length).toBe(Array.from(input).length * 2 - 1);
    expect(insertZeroWidthChars('', () => 0.1)).toBe('');
    expect(insertZeroWidthChars('a', () => 0.1)).toBe('a');
  });

  it('随机数大于 0.5 时插入另一种零宽字符', () => {
    expect(insertZeroWidthChars('abc', () => 0.9)).toBe(`a${ZWJ}b${ZWJ}c`);
  });

  it('ZWSP 分隔符仍保留在常量中供旧格式使用', () => {
    expect(ZWSP).toBe('\u200b');
  });
});
