import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TextSteganography from '@/app/text_steganography/TextSteganography';
import SensitiveWords from '@/app/text_steganography/SensitiveWords';
import { extractHiddenText, stripZeroWidth } from '@/app/lib/stego/textStego';

describe('文本隐写页面', () => {
  it('输入载体与秘密文本后可以生成并反解隐写文本', async () => {
    const user = userEvent.setup();
    render(<TextSteganography />);

    const carrier = '公开文本 Hello 😀';
    const secret = '绝密内容 secret 🔐';

    await user.type(screen.getByTestId('text-stego-carrier'), carrier);
    await user.type(screen.getByTestId('text-stego-secret'), secret);
    await user.click(screen.getByTestId('text-stego-embed'));

    const generated = (screen.getByTestId('text-stego-result') as HTMLTextAreaElement).value;
    expect(generated.length).toBeGreaterThan(carrier.length);
    expect(stripZeroWidth(generated)).toBe(carrier);
    expect(extractHiddenText(generated).text).toBe(secret);

    fireEvent.change(screen.getByTestId('text-stego-input'), { target: { value: generated } });
    await user.click(screen.getByTestId('text-stego-extract'));

    await waitFor(() => expect(screen.getByTestId('text-stego-hidden')).toHaveValue(secret));
  });

  it('普通文本反隐写会提示未检测到内容', async () => {
    const user = userEvent.setup();
    render(<TextSteganography />);

    fireEvent.change(screen.getByTestId('text-stego-input'), { target: { value: '普通文本' } });
    await user.click(screen.getByTestId('text-stego-extract'));

    expect(await screen.findByText('未检测到隐写内容或文本格式无效')).toBeInTheDocument();
  });
});

describe('敏感词绕过页面', () => {
  it('保留可见文本并插入零宽字符', async () => {
    const user = userEvent.setup();
    render(<SensitiveWords />);

    const input = '敏感词测试 😀abc';
    await user.type(screen.getByTestId('sensitive-words-input'), input);
    await user.click(screen.getByTestId('sensitive-words-process'));

    const result = (screen.getByTestId('sensitive-words-result') as HTMLTextAreaElement).value;
    expect(stripZeroWidth(result)).toBe(input);
    expect(result.length).toBeGreaterThan(input.length);
  });
});
